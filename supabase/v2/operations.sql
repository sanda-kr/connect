-- Apply after tenant-schema.sql on a NEW Connect staging database only.
begin;
alter table public.pms_memberships add column display_name text not null default '구성원' check(length(display_name) between 1 and 80);
alter table public.pms_reservations add column review_required boolean not null default false;
alter table public.pms_tasks add column checklist jsonb, add column report_note text, add column approved_at timestamptz;
alter table public.pms_settlement_drafts drop constraint pms_settlement_drafts_status_check;
alter table public.pms_settlement_drafts add constraint pms_settlement_status check(status in ('draft','review_required','external_payment_recorded'));
alter table public.pms_settlement_drafts add column external_paid_krw bigint check(external_paid_krw between 0 and 1000000000), add column external_paid_at timestamptz, add column external_reference text;
create unique index pms_one_active_cleaner on public.pms_task_assignments(workspace_id,task_id) where status in ('offered','accepted');
create table connect_private.invites(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.pms_workspaces(id) on delete restrict,
 token_hash bytea unique not null, email text not null,
 role text not null check(role in ('manager','cleaner','accountant')),
 display_name text not null check(length(display_name) between 1 and 80),
 created_by uuid not null references auth.users(id), expires_at timestamptz not null,
 used_at timestamptz, revoked_at timestamptz
);
alter table connect_private.invites enable row level security;
revoke all on connect_private.invites from public, anon, authenticated;
create table public.pms_audit (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.pms_workspaces(id),
 actor_id uuid not null references auth.users(id), action text not null, entity_id uuid,
 created_at timestamptz not null default now()
);
alter table public.pms_audit enable row level security;
revoke all on public.pms_audit from public, anon, authenticated;
grant select on public.pms_audit to authenticated;
create policy pms_audit_owner_read on public.pms_audit for select to authenticated using(connect_private.has_role(workspace_id,array['owner']));
create index pms_audit_workspace_time on public.pms_audit(workspace_id,created_at desc);
-- Immutable reservation import IDs; workspace property row lock serializes overlap checks.
-- All callers enter via command() which authenticates and authorizes in the same transaction.
create function connect_private.save_booking(w uuid,p uuid,c text,ext text,ci date,co date) returns uuid
language plpgsql security definer set search_path='' as $$
declare rid uuid; old_row public.pms_reservations%rowtype; task_row public.pms_tasks%rowtype;
begin
 if not connect_private.has_role(w,array['owner','manager']) then raise exception 'not authorized' using errcode='42501'; end if;
 if c is null or c not in ('manual','airbnb','booking','trip','agoda','other') or ext is null or length(ext) not between 1 and 200 or ci is null or co is null or co<=ci or co-ci>730 then raise exception 'invalid reservation'; end if;
 perform 1 from public.pms_properties where workspace_id=w and id=p for update;
 if not found then raise exception 'property unavailable' using errcode='42501'; end if;
 select * into old_row from public.pms_reservations where workspace_id=w and property_id=p and channel=c and external_id=ext for update;
 if exists(select 1 from public.pms_reservations r where r.workspace_id=w and r.property_id=p and r.status='confirmed' and r.checkin<co and r.checkout>ci and (old_row.id is null or r.id<>old_row.id)) then
  raise exception 'overlapping reservation: review before importing' using errcode='23505';
 end if;
 if old_row.id is null then
  insert into public.pms_reservations(workspace_id,property_id,channel,external_id,checkin,checkout) values(w,p,c,ext,ci,co) returning id into rid;
 else
  rid:=old_row.id;
  update public.pms_reservations set checkin=ci,checkout=co,status='confirmed' where id=rid;
 end if;
 select * into task_row from public.pms_tasks where workspace_id=w and reservation_id=rid and kind='cleaning' for update;
 if task_row.id is null then
  if co >= (now() at time zone 'Asia/Seoul')::date then
   insert into public.pms_tasks(workspace_id,property_id,reservation_id,due_date,kind) values(w,p,rid,co,'cleaning');
  end if;
 elsif task_row.due_date<>co or old_row.status='cancelled' then
  if task_row.status in ('pending','cancelled') then
   update public.pms_tasks set due_date=co,status='pending' where id=task_row.id;
  elsif task_row.status='approved' then
   update public.pms_reservations set review_required=true where id=rid;
  else
   update public.pms_tasks set status='needs_review' where id=task_row.id;
   update public.pms_reservations set review_required=true where id=rid;
  end if;
 end if;
 return rid;
end $$;
revoke all on function connect_private.save_booking(uuid,uuid,text,text,date,date) from public,anon,authenticated;
create function connect_private.command(a text,v jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); em text; w uuid; p uuid; t uuid; rid uuid; cleaner uuid; target uuid;
 role_name text; name_text text; token text; invite_row connect_private.invites%rowtype;
 task_row public.pms_tasks%rowtype; reservation_row public.pms_reservations%rowtype; event jsonb; n int:=0; amount bigint; tax text; reference text; status_text text;
begin
 if u is null or jsonb_typeof(v)<>'object' or length(v::text)>300000 then raise exception 'not authorized or invalid request' using errcode='42501'; end if;
 select lower(email) into em from auth.users where id=u and email_confirmed_at is not null and email is not null;
 if em is null then raise exception 'verified email required' using errcode='42501'; end if;
 if a='create_workspace' then
  name_text:=trim(v->>'name');
  if name_text is null or length(name_text) not between 1 and 100 then raise exception 'invalid workspace name'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,0));
  if (select count(*) from public.pms_memberships where user_id=u and role='owner' and active)>=3 then raise exception 'workspace quota'; end if;
  insert into public.pms_workspaces(name) values(name_text) returning id into w;
  insert into public.pms_memberships(workspace_id,user_id,role,display_name) values(w,u,'owner',left(coalesce(nullif(trim(v->>'display_name'),''),'호스트'),80));
  insert into public.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,a,w);
  return jsonb_build_object('workspace_id',w);
 elsif a='accept_invite' then
  token:=v->>'token';
  if token is null or token !~ '^[a-f0-9]{64}$' then raise exception 'invalid invitation'; end if;
  select * into invite_row from connect_private.invites where token_hash=sha256(convert_to(token,'UTF8')) for update;
  if invite_row.id is null or invite_row.email<>em or invite_row.used_at is not null or invite_row.revoked_at is not null or invite_row.expires_at<=now() then raise exception 'invalid or expired invitation' using errcode='42501'; end if;
  w:=invite_row.workspace_id;
  if exists(select 1 from public.pms_memberships where workspace_id=w and user_id=u and active) then raise exception 'already a member'; end if;
  insert into public.pms_memberships(workspace_id,user_id,role,display_name) values(w,u,invite_row.role,invite_row.display_name)
   on conflict(workspace_id,user_id) do update set role=excluded.role,display_name=excluded.display_name,active=true
   where not public.pms_memberships.active and public.pms_memberships.role<>'owner';
  if not found then raise exception 'membership cannot be changed'; end if;
  update connect_private.invites set used_at=now() where id=invite_row.id;
  insert into public.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,a,u);
  return jsonb_build_object('workspace_id',w);
 end if;
 w:=(v->>'workspace_id')::uuid;
 -- Lock caller membership; revocation and mutation serialize within a workspace.
 select role into role_name from public.pms_memberships where workspace_id=w and user_id=u and active for update;
 if role_name is null then raise exception 'not authorized' using errcode='42501'; end if;
 if a='invite' then
  if role_name<>'owner' then raise exception 'owner required' using errcode='42501'; end if;
  name_text:=trim(v->>'name');
  if name_text is null or length(name_text) not between 1 and 80 or (v->>'email') is null or length(v->>'email')>254 or (v->>'email') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or (v->>'role') is null or (v->>'role') not in ('manager','cleaner','accountant') then raise exception 'invalid invitation'; end if;
  update connect_private.invites set revoked_at=now() where workspace_id=w and email=lower(trim(v->>'email')) and used_at is null and revoked_at is null;
  token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
  insert into connect_private.invites(workspace_id,token_hash,email,role,display_name,created_by,expires_at)
   values(w,sha256(convert_to(token,'UTF8')),lower(trim(v->>'email')),v->>'role',name_text,u,now()+interval '72 hours') returning id into target;
  insert into public.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,a,target);
  return jsonb_build_object('token',token,'expires_hours',72);
 elsif a='revoke_member' then
  if role_name<>'owner' then raise exception 'owner required' using errcode='42501'; end if;
  target:=(v->>'user_id')::uuid;
  update public.pms_memberships set active=false where workspace_id=w and user_id=target and role<>'owner' and active;
  if not found then raise exception 'member unavailable'; end if;
  update public.pms_tasks j set status='needs_review' where j.workspace_id=w and j.status in ('assigned','in_progress','submitted') and exists(select 1 from public.pms_task_assignments b where b.workspace_id=w and b.task_id=j.id and b.cleaner_id=target and b.status in ('offered','accepted'));
  update public.pms_task_assignments set status='revoked' where workspace_id=w and cleaner_id=target and status in ('offered','accepted') and exists(select 1 from public.pms_tasks j where j.id=task_id and j.status<>'approved');
 elsif a='add_property' then
  if role_name not in ('owner','manager') then raise exception 'not authorized' using errcode='42501'; end if;
  name_text:=trim(v->>'name'); if name_text is null or length(name_text) not between 1 and 150 then raise exception 'invalid property'; end if;
  insert into public.pms_properties(workspace_id,name) values(w,name_text) returning id into target;
 elsif a='save_reservation' then
  if role_name not in ('owner','manager') then raise exception 'not authorized' using errcode='42501'; end if;
  target:=connect_private.save_booking(w,(v->>'property_id')::uuid,'manual',v->>'external_id',(v->>'checkin')::date,(v->>'checkout')::date);
 elsif a='import_calendar' then
  if role_name not in ('owner','manager') then raise exception 'not authorized' using errcode='42501'; end if;
  if jsonb_typeof(v->'events') is distinct from 'array' or jsonb_array_length(v->'events')>200 or (v->>'channel') is null or (v->>'channel') not in ('airbnb','booking','trip','agoda','other') then raise exception 'invalid import'; end if;
  p:=(v->>'property_id')::uuid;
  for event in select value from jsonb_array_elements(v->'events') loop
   perform connect_private.save_booking(w,p,v->>'channel',event->>'uid',(event->>'checkin')::date,(event->>'checkout')::date);
   n:=n+1;
  end loop;
  target:=p;
 elsif a='cancel_reservation' then
  if role_name not in ('owner','manager') then raise exception 'not authorized' using errcode='42501'; end if;
  rid:=(v->>'reservation_id')::uuid;
  select * into reservation_row from public.pms_reservations where workspace_id=w and id=rid for update;
  if not found then raise exception 'reservation unavailable'; end if;
  update public.pms_reservations set status='cancelled',review_required=exists(select 1 from public.pms_tasks where workspace_id=w and reservation_id=rid and status not in ('pending','cancelled')) where id=rid;
  update public.pms_tasks set status=case when status='pending' then 'cancelled' else 'needs_review' end where workspace_id=w and reservation_id=rid and status not in ('approved','cancelled');
  target:=rid;
 elsif a in ('assign','accept','decline','start','submit','approve','review_task','settlement','record_external_payment') then
  t:=(v->>'task_id')::uuid;
  select * into task_row from public.pms_tasks where workspace_id=w and id=t for update;
  if not found then raise exception 'task unavailable' using errcode='42501'; end if;
  if a='assign' then
   if role_name not in ('owner','manager') or task_row.status<>'pending' then raise exception 'assignment unavailable' using errcode='42501'; end if;
   cleaner:=(v->>'cleaner_id')::uuid;
   if not exists(select 1 from public.pms_memberships where workspace_id=w and user_id=cleaner and active and role='cleaner') then raise exception 'cleaner unavailable'; end if;
   insert into public.pms_task_assignments(workspace_id,task_id,cleaner_id) values(w,t,cleaner)
    on conflict(workspace_id,task_id,cleaner_id) do update set status='offered' where public.pms_task_assignments.status in ('declined','revoked');
   if not found then raise exception 'assignment unavailable'; end if;
   update public.pms_tasks set status='assigned' where id=t;
  elsif a in ('accept','decline','start','submit') then
   if role_name<>'cleaner' then raise exception 'cleaner required' using errcode='42501'; end if;
   if a in ('accept','decline') then
    if task_row.status<>'assigned' then raise exception 'offer unavailable'; end if;
    update public.pms_task_assignments set status=case when a='accept' then 'accepted' else 'declined' end where workspace_id=w and task_id=t and cleaner_id=u and status='offered';
    if not found then raise exception 'offer unavailable' using errcode='42501'; end if;
    if a='decline' then update public.pms_tasks set status='pending' where id=t; end if;
   else
    if not exists(select 1 from public.pms_task_assignments where workspace_id=w and task_id=t and cleaner_id=u and status='accepted') then raise exception 'assignment unavailable' using errcode='42501'; end if;
    if a='start' then
     if task_row.status<>'assigned' then raise exception 'task unavailable'; end if;
     update public.pms_tasks set status='in_progress' where id=t;
    else
     if task_row.status<>'in_progress' or not exists(select 1 from public.pms_task_evidence e where e.workspace_id=w and e.task_id=t and e.uploader_id=u) or not coalesce((v->'checklist') @> '{"bedding":true,"bathroom":true,"floor":true,"kitchen":true,"trash":true}'::jsonb,false) or length(coalesce(v->>'note',''))>500 then raise exception 'complete all checklist items'; end if;
     update public.pms_tasks set status='submitted',checklist='{"bedding":true,"bathroom":true,"floor":true,"kitchen":true,"trash":true}'::jsonb,report_note=coalesce(v->>'note','') where id=t;
    end if;
   end if;
  elsif a='approve' then
   if role_name not in ('owner','manager') or task_row.status<>'submitted' then raise exception 'approval unavailable' using errcode='42501'; end if;
   update public.pms_tasks set status='approved',approved_at=now() where id=t;
  elsif a='review_task' then
   if role_name not in ('owner','manager') or task_row.status<>'needs_review' then raise exception 'review unavailable' using errcode='42501'; end if;
   select * into reservation_row from public.pms_reservations where workspace_id=w and id=task_row.reservation_id;
   if not found then raise exception 'reservation unavailable'; end if;
   update public.pms_task_assignments set status='revoked' where workspace_id=w and task_id=t and status in ('offered','accepted');
   update public.pms_tasks set due_date=reservation_row.checkout,status=case when reservation_row.status='cancelled' then 'cancelled' else 'pending' end,checklist=null,report_note=null where id=t;
   update public.pms_reservations set review_required=false where id=reservation_row.id;
  elsif a='settlement' then
   if role_name<>'owner' or task_row.status<>'approved' then raise exception 'approval required' using errcode='42501'; end if;
   cleaner:=(v->>'cleaner_id')::uuid; amount:=(v->>'gross_krw')::bigint; tax:=v->>'tax_mode';
   if amount is null or amount<0 or amount>1000000000 or tax is null or tax not in ('unclassified','business_income_candidate','no_withholding_candidate') then raise exception 'invalid settlement'; end if;
   if not exists(select 1 from public.pms_task_assignments where workspace_id=w and task_id=t and cleaner_id=cleaner and status='accepted') then raise exception 'assignment unavailable'; end if;
   insert into public.pms_settlement_drafts(workspace_id,task_id,cleaner_id,gross_krw,tax_mode,status) values(w,t,cleaner,amount,tax,'review_required')
    on conflict(workspace_id,task_id,cleaner_id) do update set gross_krw=excluded.gross_krw,tax_mode=excluded.tax_mode where public.pms_settlement_drafts.status in ('draft','review_required') returning id into target;
   if not found then raise exception 'settlement is locked'; end if;
  else
   if role_name<>'owner' or task_row.status<>'approved' then raise exception 'owner required' using errcode='42501'; end if;
   amount:=(v->>'paid_krw')::bigint; reference:=trim(v->>'reference');
   if amount is null or amount<0 or amount>1000000000 or reference is null or length(reference) not between 1 and 100 or (v->>'ack') is distinct from 'external-record-only' then raise exception 'invalid external record'; end if;
   update public.pms_settlement_drafts set status='external_payment_recorded',external_paid_krw=amount,external_paid_at=now(),external_reference=reference
    where workspace_id=w and task_id=t and id=(v->>'settlement_id')::uuid and status in ('draft','review_required') returning id into target;
   if not found then raise exception 'settlement unavailable'; end if;
  end if;
  target:=coalesce(target,t);
 else
  raise exception 'unsupported command';
 end if;
 insert into public.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,a,target);
 return jsonb_build_object('id',target,'count',n);
end $$;
revoke all on function connect_private.command(text,jsonb) from public,anon;
grant execute on function connect_private.command(text,jsonb) to authenticated;
-- Exposed wrapper does not run as definer. Private function enforces every authorization.
create function public.pms_command(action text,payload jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select connect_private.command(action,payload) $$;
revoke all on function public.pms_command(text,jsonb) from public,anon;
grant execute on function public.pms_command(text,jsonb) to authenticated;
commit;
