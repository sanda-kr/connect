-- Roompio shared-project pilot, source a452ae1655c2eb1d0579d750c6d29774d6000dac.
-- Additive only; no existing public table, auth configuration, or unrelated bucket is modified.
-- Actual business data is in roompio; private helpers in roompio_private.
-- Data API uses new public.pms_* SECURITY INVOKER views/RPCs; no PostgREST schema change.
-- Apply once, only after collision and existing-policy checks. Pilot owners are seeded privately, not in source.
begin;
-- Staging-only, additive v2 candidate. DO NOT run against existing production.
-- Requires a separate Supabase staging project. Not a complete migration of legacy data.

create schema roompio;
create schema roompio_private;
revoke all on schema roompio from public,anon,authenticated;
grant usage on schema roompio to authenticated;
create table roompio_private.pilot_owners (
 email text primary key check(email=lower(trim(email))),
 enabled boolean not null default true
);
alter table roompio_private.pilot_owners enable row level security;
revoke all on roompio_private.pilot_owners from public,anon,authenticated,service_role;
revoke all on schema roompio_private from public, anon, authenticated;
grant usage on schema roompio_private to authenticated;
create table roompio.pms_workspaces (
 id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 100),
 created_at timestamptz not null default now()
);
create table roompio.pms_memberships (
 workspace_id uuid not null references roompio.pms_workspaces(id) on delete restrict,
 user_id uuid not null references auth.users(id) on delete restrict,
 role text not null check(role in ('owner','manager','cleaner','accountant')),
 active boolean not null default true, primary key(workspace_id,user_id)
);
create table roompio.pms_properties (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references roompio.pms_workspaces(id) on delete restrict,
 name text not null check(length(trim(name)) between 1 and 150), timezone text not null default 'Asia/Seoul',
 unique(workspace_id,id)
);
create table roompio.pms_reservations (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null, property_id uuid not null,
 channel text not null, external_id text not null, checkin date not null, checkout date not null,
 status text not null default 'confirmed' check(status in ('confirmed','cancelled')),
 check(checkout>checkin),
 foreign key(workspace_id,property_id) references roompio.pms_properties(workspace_id,id) on delete restrict,
 unique(workspace_id,property_id,channel,external_id),
 unique(workspace_id,property_id,id)
);
create table roompio.pms_tasks (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null, property_id uuid not null,
 reservation_id uuid, due_date date not null, kind text not null default 'cleaning',
 status text not null default 'pending' check(status in ('pending','assigned','in_progress','submitted','approved','needs_review','cancelled')),
 foreign key(workspace_id,property_id) references roompio.pms_properties(workspace_id,id) on delete restrict,
 foreign key(workspace_id,property_id,reservation_id) references roompio.pms_reservations(workspace_id,property_id,id) on delete restrict,
 unique(workspace_id,id), unique(workspace_id,reservation_id,kind)
);
create table roompio.pms_task_assignments (
 workspace_id uuid not null, task_id uuid not null, cleaner_id uuid not null,
 status text not null default 'offered' check(status in ('offered','accepted','declined','revoked')),
 primary key(workspace_id,task_id,cleaner_id),
 foreign key(workspace_id,task_id) references roompio.pms_tasks(workspace_id,id) on delete restrict,
 foreign key(workspace_id,cleaner_id) references roompio.pms_memberships(workspace_id,user_id) on delete restrict
);
create table roompio.pms_settlement_drafts (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null, task_id uuid not null, cleaner_id uuid not null,
 gross_krw bigint not null check(gross_krw between 0 and 1000000000),
 tax_mode text not null check(tax_mode in ('unclassified','business_income_candidate','no_withholding_candidate')),
 status text not null default 'draft' check(status in ('draft','review_required')),
 foreign key(workspace_id,task_id,cleaner_id) references roompio.pms_task_assignments(workspace_id,task_id,cleaner_id) on delete restrict,
 unique(workspace_id,task_id,cleaner_id)
);
create index pms_memberships_user_idx on roompio.pms_memberships(user_id,workspace_id) where active;
create index pms_tasks_property_idx on roompio.pms_tasks(workspace_id,property_id,due_date);
create index pms_assignments_cleaner_idx on roompio.pms_task_assignments(cleaner_id,workspace_id,task_id);
create index pms_reservations_property_idx on roompio.pms_reservations(workspace_id,property_id,checkin);
-- Functions live in a non-exposed schema, fixed search_path, auth.uid() only; avoid recursive RLS.
create function roompio_private.has_role(w uuid, roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from roompio.pms_memberships m where m.workspace_id=w and m.user_id=(select auth.uid()) and m.active and m.role=any(roles))
$$;
create function roompio_private.has_assignment(w uuid,t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select roompio_private.has_role(w,array['cleaner']) and exists(select 1 from roompio.pms_task_assignments a where a.workspace_id=w and a.task_id=t and a.cleaner_id=(select auth.uid()) and a.status in ('offered','accepted'))
$$;
create function roompio_private.can_read_property(w uuid,p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select roompio_private.has_role(w,array['owner','manager','accountant']) or
 exists(select 1 from roompio.pms_tasks t where t.workspace_id=w and t.property_id=p and roompio_private.has_assignment(w,t.id))
$$;
revoke all on function roompio_private.has_role(uuid,text[]) from public, anon;
revoke all on function roompio_private.has_assignment(uuid,uuid) from public, anon;
revoke all on function roompio_private.can_read_property(uuid,uuid) from public, anon;
grant execute on function roompio_private.has_role(uuid,text[]),roompio_private.has_assignment(uuid,uuid),roompio_private.can_read_property(uuid,uuid) to authenticated;
-- Read-only data API initially. Mutation APIs will be implemented as reviewed transactional RPCs.
-- No authenticated direct writes, including membership/role escalation.
do $$ declare t text; begin
 foreach t in array array['pms_workspaces','pms_memberships','pms_properties','pms_reservations','pms_tasks','pms_task_assignments','pms_settlement_drafts'] loop
  execute format('alter table roompio.%I enable row level security',t);
  execute format('revoke all on table roompio.%I from public, anon, authenticated',t);
  execute format('grant select on table roompio.%I to authenticated',t);
 end loop;
end $$;
create policy pms_workspace_read on roompio.pms_workspaces for select to authenticated
 using(roompio_private.has_role(id,array['owner','manager','cleaner','accountant']));
create policy pms_membership_read on roompio.pms_memberships for select to authenticated
 using((user_id=(select auth.uid()) and active) or roompio_private.has_role(workspace_id,array['owner','manager']));
create policy pms_property_read on roompio.pms_properties for select to authenticated
 using(roompio_private.can_read_property(workspace_id,id));
create policy pms_reservation_read on roompio.pms_reservations for select to authenticated
 using(roompio_private.has_role(workspace_id,array['owner','manager','accountant']));
create policy pms_task_read on roompio.pms_tasks for select to authenticated
 using(roompio_private.has_role(workspace_id,array['owner','manager']) or roompio_private.has_assignment(workspace_id,id));
create policy pms_assignment_read on roompio.pms_task_assignments for select to authenticated
 using(roompio_private.has_role(workspace_id,array['owner','manager']) or (cleaner_id=(select auth.uid()) and roompio_private.has_assignment(workspace_id,task_id)));
create policy pms_settlement_read on roompio.pms_settlement_drafts for select to authenticated
 using(roompio_private.has_role(workspace_id,array['owner','accountant']) or (cleaner_id=(select auth.uid()) and roompio_private.has_role(workspace_id,array['cleaner'])));

-- Apply after tenant-schema.sql on a NEW Connect staging database only.

alter table roompio.pms_memberships add column display_name text not null default '구성원' check(length(display_name) between 1 and 80);
alter table roompio.pms_reservations add column review_required boolean not null default false;
alter table roompio.pms_tasks add column checklist jsonb, add column report_note text, add column approved_at timestamptz;
alter table roompio.pms_settlement_drafts drop constraint pms_settlement_drafts_status_check;
alter table roompio.pms_settlement_drafts add constraint pms_settlement_status check(status in ('draft','review_required','external_payment_recorded'));
alter table roompio.pms_settlement_drafts add column external_paid_krw bigint check(external_paid_krw between 0 and 1000000000), add column external_paid_at timestamptz, add column external_reference text;
create unique index pms_one_active_cleaner on roompio.pms_task_assignments(workspace_id,task_id) where status in ('offered','accepted');
create table roompio_private.invites(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references roompio.pms_workspaces(id) on delete restrict,
 token_hash bytea unique not null, email text not null,
 role text not null check(role in ('manager','cleaner','accountant')),
 display_name text not null check(length(display_name) between 1 and 80),
 created_by uuid not null references auth.users(id), expires_at timestamptz not null,
 used_at timestamptz, revoked_at timestamptz
);
alter table roompio_private.invites enable row level security;
revoke all on roompio_private.invites from public, anon, authenticated;
create table roompio.pms_audit (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references roompio.pms_workspaces(id),
 actor_id uuid not null references auth.users(id), action text not null, entity_id uuid,
 created_at timestamptz not null default now()
);
alter table roompio.pms_audit enable row level security;
revoke all on roompio.pms_audit from public, anon, authenticated;
grant select on roompio.pms_audit to authenticated;
create policy pms_audit_owner_read on roompio.pms_audit for select to authenticated using(roompio_private.has_role(workspace_id,array['owner']));
create index pms_audit_workspace_time on roompio.pms_audit(workspace_id,created_at desc);
-- Immutable reservation import IDs; workspace property row lock serializes overlap checks.
-- All callers enter via command() which authenticates and authorizes in the same transaction.
create function roompio_private.save_booking(w uuid,p uuid,c text,ext text,ci date,co date) returns uuid
language plpgsql security definer set search_path='' as $$
declare rid uuid; old_row roompio.pms_reservations%rowtype; task_row roompio.pms_tasks%rowtype;
begin
 if not roompio_private.has_role(w,array['owner','manager']) then raise exception 'not authorized' using errcode='42501'; end if;
 if c is null or c not in ('manual','airbnb','booking','trip','agoda','other') or ext is null or length(ext) not between 1 and 200 or ci is null or co is null or co<=ci or co-ci>730 then raise exception 'invalid reservation'; end if;
 perform 1 from roompio.pms_properties where workspace_id=w and id=p for update;
 if not found then raise exception 'property unavailable' using errcode='42501'; end if;
 select * into old_row from roompio.pms_reservations where workspace_id=w and property_id=p and channel=c and external_id=ext for update;
 if exists(select 1 from roompio.pms_reservations r where r.workspace_id=w and r.property_id=p and r.status='confirmed' and r.checkin<co and r.checkout>ci and (old_row.id is null or r.id<>old_row.id)) then
  raise exception 'overlapping reservation: review before importing' using errcode='23505';
 end if;
 if old_row.id is null then
  insert into roompio.pms_reservations(workspace_id,property_id,channel,external_id,checkin,checkout) values(w,p,c,ext,ci,co) returning id into rid;
 else
  rid:=old_row.id;
  update roompio.pms_reservations set checkin=ci,checkout=co,status='confirmed' where id=rid;
 end if;
 select * into task_row from roompio.pms_tasks where workspace_id=w and reservation_id=rid and kind='cleaning' for update;
 if task_row.id is null then
  if co >= (now() at time zone 'Asia/Seoul')::date then
   insert into roompio.pms_tasks(workspace_id,property_id,reservation_id,due_date,kind) values(w,p,rid,co,'cleaning');
  end if;
 elsif task_row.due_date<>co or old_row.status='cancelled' then
  if task_row.status in ('pending','cancelled') then
   update roompio.pms_tasks set due_date=co,status='pending' where id=task_row.id;
  elsif task_row.status='approved' then
   update roompio.pms_reservations set review_required=true where id=rid;
  else
   update roompio.pms_tasks set status='needs_review' where id=task_row.id;
   update roompio.pms_reservations set review_required=true where id=rid;
  end if;
 end if;
 return rid;
end $$;
revoke all on function roompio_private.save_booking(uuid,uuid,text,text,date,date) from public,anon,authenticated;
create function roompio_private.command(a text,v jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); em text; w uuid; p uuid; t uuid; rid uuid; cleaner uuid; target uuid;
 role_name text; name_text text; token text; invite_row roompio_private.invites%rowtype;
 task_row roompio.pms_tasks%rowtype; reservation_row roompio.pms_reservations%rowtype; event jsonb; n int:=0; amount bigint; tax text; reference text; status_text text;
begin
 if u is null or jsonb_typeof(v)<>'object' or length(v::text)>300000 then raise exception 'not authorized or invalid request' using errcode='42501'; end if;
 select lower(email) into em from auth.users where id=u and email_confirmed_at is not null and email is not null;
 if em is null then raise exception 'verified email required' using errcode='42501'; end if;
 if a='create_workspace' then
  if not exists(select 1 from roompio_private.pilot_owners where email=em and enabled) then raise exception 'pilot owner approval required' using errcode='42501';end if;
  name_text:=trim(v->>'name');
  if name_text is null or length(name_text) not between 1 and 100 then raise exception 'invalid workspace name'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,0));
  if (select count(*) from roompio.pms_memberships where user_id=u and role='owner' and active)>=3 then raise exception 'workspace quota'; end if;
  insert into roompio.pms_workspaces(name) values(name_text) returning id into w;
  insert into roompio.pms_memberships(workspace_id,user_id,role,display_name) values(w,u,'owner',left(coalesce(nullif(trim(v->>'display_name'),''),'호스트'),80));
  insert into roompio.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,a,w);
  return jsonb_build_object('workspace_id',w);
 elsif a='accept_invite' then
  token:=v->>'token';
  if token is null or token !~ '^[a-f0-9]{64}$' then raise exception 'invalid invitation'; end if;
  select * into invite_row from roompio_private.invites where token_hash=sha256(convert_to(token,'UTF8')) for update;
  if invite_row.id is null or invite_row.email<>em or invite_row.used_at is not null or invite_row.revoked_at is not null or invite_row.expires_at<=now() then raise exception 'invalid or expired invitation' using errcode='42501'; end if;
  w:=invite_row.workspace_id;
  if exists(select 1 from roompio.pms_memberships where workspace_id=w and user_id=u and active) then raise exception 'already a member'; end if;
  insert into roompio.pms_memberships(workspace_id,user_id,role,display_name) values(w,u,invite_row.role,invite_row.display_name)
   on conflict(workspace_id,user_id) do update set role=excluded.role,display_name=excluded.display_name,active=true
   where not roompio.pms_memberships.active and roompio.pms_memberships.role<>'owner';
  if not found then raise exception 'membership cannot be changed'; end if;
  update roompio_private.invites set used_at=now() where id=invite_row.id;
  insert into roompio.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,a,u);
  return jsonb_build_object('workspace_id',w);
 end if;
 w:=(v->>'workspace_id')::uuid;
 -- Lock caller membership; revocation and mutation serialize within a workspace.
 select role into role_name from roompio.pms_memberships where workspace_id=w and user_id=u and active for update;
 if role_name is null then raise exception 'not authorized' using errcode='42501'; end if;
 if a='invite' then
  if role_name<>'owner' then raise exception 'owner required' using errcode='42501'; end if;
  name_text:=trim(v->>'name');
  if name_text is null or length(name_text) not between 1 and 80 or (v->>'email') is null or length(v->>'email')>254 or (v->>'email') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or (v->>'role') is null or (v->>'role') not in ('manager','cleaner','accountant') then raise exception 'invalid invitation'; end if;
  update roompio_private.invites set revoked_at=now() where workspace_id=w and email=lower(trim(v->>'email')) and used_at is null and revoked_at is null;
  token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
  insert into roompio_private.invites(workspace_id,token_hash,email,role,display_name,created_by,expires_at)
   values(w,sha256(convert_to(token,'UTF8')),lower(trim(v->>'email')),v->>'role',name_text,u,now()+interval '72 hours') returning id into target;
  insert into roompio.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,a,target);
  return jsonb_build_object('token',token,'expires_hours',72);
 elsif a='revoke_member' then
  if role_name<>'owner' then raise exception 'owner required' using errcode='42501'; end if;
  target:=(v->>'user_id')::uuid;
  update roompio.pms_memberships set active=false where workspace_id=w and user_id=target and role<>'owner' and active;
  if not found then raise exception 'member unavailable'; end if;
  update roompio.pms_tasks j set status='needs_review' where j.workspace_id=w and j.status in ('assigned','in_progress','submitted') and exists(select 1 from roompio.pms_task_assignments b where b.workspace_id=w and b.task_id=j.id and b.cleaner_id=target and b.status in ('offered','accepted'));
  update roompio.pms_task_assignments set status='revoked' where workspace_id=w and cleaner_id=target and status in ('offered','accepted') and exists(select 1 from roompio.pms_tasks j where j.id=task_id and j.status<>'approved');
 elsif a='add_property' then
  if role_name not in ('owner','manager') then raise exception 'not authorized' using errcode='42501'; end if;
  name_text:=trim(v->>'name'); if name_text is null or length(name_text) not between 1 and 150 then raise exception 'invalid property'; end if;
  insert into roompio.pms_properties(workspace_id,name) values(w,name_text) returning id into target;
 elsif a='save_reservation' then
  if role_name not in ('owner','manager') then raise exception 'not authorized' using errcode='42501'; end if;
  target:=roompio_private.save_booking(w,(v->>'property_id')::uuid,'manual',v->>'external_id',(v->>'checkin')::date,(v->>'checkout')::date);
 elsif a='import_calendar' then
  if role_name not in ('owner','manager') then raise exception 'not authorized' using errcode='42501'; end if;
  if jsonb_typeof(v->'events') is distinct from 'array' or jsonb_array_length(v->'events')>200 or (v->>'channel') is null or (v->>'channel') not in ('airbnb','booking','trip','agoda','other') then raise exception 'invalid import'; end if;
  p:=(v->>'property_id')::uuid;
  for event in select value from jsonb_array_elements(v->'events') loop
   perform roompio_private.save_booking(w,p,v->>'channel',event->>'uid',(event->>'checkin')::date,(event->>'checkout')::date);
   n:=n+1;
  end loop;
  target:=p;
 elsif a='cancel_reservation' then
  if role_name not in ('owner','manager') then raise exception 'not authorized' using errcode='42501'; end if;
  rid:=(v->>'reservation_id')::uuid;
  select * into reservation_row from roompio.pms_reservations where workspace_id=w and id=rid for update;
  if not found then raise exception 'reservation unavailable'; end if;
  update roompio.pms_reservations set status='cancelled',review_required=exists(select 1 from roompio.pms_tasks where workspace_id=w and reservation_id=rid and status not in ('pending','cancelled')) where id=rid;
  update roompio.pms_tasks set status=case when status='pending' then 'cancelled' else 'needs_review' end where workspace_id=w and reservation_id=rid and status not in ('approved','cancelled');
  target:=rid;
 elsif a in ('assign','accept','decline','start','submit','approve','review_task','settlement','record_external_payment') then
  t:=(v->>'task_id')::uuid;
  select * into task_row from roompio.pms_tasks where workspace_id=w and id=t for update;
  if not found then raise exception 'task unavailable' using errcode='42501'; end if;
  if a='assign' then
   if role_name not in ('owner','manager') or task_row.status<>'pending' then raise exception 'assignment unavailable' using errcode='42501'; end if;
   cleaner:=(v->>'cleaner_id')::uuid;
   if not exists(select 1 from roompio.pms_memberships where workspace_id=w and user_id=cleaner and active and role='cleaner') then raise exception 'cleaner unavailable'; end if;
   insert into roompio.pms_task_assignments(workspace_id,task_id,cleaner_id) values(w,t,cleaner)
    on conflict(workspace_id,task_id,cleaner_id) do update set status='offered' where roompio.pms_task_assignments.status in ('declined','revoked');
   if not found then raise exception 'assignment unavailable'; end if;
   update roompio.pms_tasks set status='assigned' where id=t;
  elsif a in ('accept','decline','start','submit') then
   if role_name<>'cleaner' then raise exception 'cleaner required' using errcode='42501'; end if;
   if a in ('accept','decline') then
    if task_row.status<>'assigned' then raise exception 'offer unavailable'; end if;
    update roompio.pms_task_assignments set status=case when a='accept' then 'accepted' else 'declined' end where workspace_id=w and task_id=t and cleaner_id=u and status='offered';
    if not found then raise exception 'offer unavailable' using errcode='42501'; end if;
    if a='decline' then update roompio.pms_tasks set status='pending' where id=t; end if;
   else
    if not exists(select 1 from roompio.pms_task_assignments where workspace_id=w and task_id=t and cleaner_id=u and status='accepted') then raise exception 'assignment unavailable' using errcode='42501'; end if;
    if a='start' then
     if task_row.status<>'assigned' then raise exception 'task unavailable'; end if;
     update roompio.pms_tasks set status='in_progress' where id=t;
    else
     if task_row.status<>'in_progress' or not exists(select 1 from roompio.pms_task_evidence e where e.workspace_id=w and e.task_id=t and e.uploader_id=u) or not coalesce((v->'checklist') @> '{"bedding":true,"bathroom":true,"floor":true,"kitchen":true,"trash":true}'::jsonb,false) or length(coalesce(v->>'note',''))>500 then raise exception 'complete all checklist items'; end if;
     update roompio.pms_tasks set status='submitted',checklist='{"bedding":true,"bathroom":true,"floor":true,"kitchen":true,"trash":true}'::jsonb,report_note=coalesce(v->>'note','') where id=t;
    end if;
   end if;
  elsif a='approve' then
   if role_name not in ('owner','manager') or task_row.status<>'submitted' then raise exception 'approval unavailable' using errcode='42501'; end if;
   update roompio.pms_tasks set status='approved',approved_at=now() where id=t;
  elsif a='review_task' then
   if role_name not in ('owner','manager') or task_row.status<>'needs_review' then raise exception 'review unavailable' using errcode='42501'; end if;
   select * into reservation_row from roompio.pms_reservations where workspace_id=w and id=task_row.reservation_id;
   if not found then raise exception 'reservation unavailable'; end if;
   update roompio.pms_task_assignments set status='revoked' where workspace_id=w and task_id=t and status in ('offered','accepted');
   update roompio.pms_tasks set due_date=reservation_row.checkout,status=case when reservation_row.status='cancelled' then 'cancelled' else 'pending' end,checklist=null,report_note=null where id=t;
   update roompio.pms_reservations set review_required=false where id=reservation_row.id;
  elsif a='settlement' then
   if role_name<>'owner' or task_row.status<>'approved' then raise exception 'approval required' using errcode='42501'; end if;
   cleaner:=(v->>'cleaner_id')::uuid; amount:=(v->>'gross_krw')::bigint; tax:=v->>'tax_mode';
   if amount is null or amount<0 or amount>1000000000 or tax is null or tax not in ('unclassified','business_income_candidate','no_withholding_candidate') then raise exception 'invalid settlement'; end if;
   if not exists(select 1 from roompio.pms_task_assignments where workspace_id=w and task_id=t and cleaner_id=cleaner and status='accepted') then raise exception 'assignment unavailable'; end if;
   insert into roompio.pms_settlement_drafts(workspace_id,task_id,cleaner_id,gross_krw,tax_mode,status) values(w,t,cleaner,amount,tax,'review_required')
    on conflict(workspace_id,task_id,cleaner_id) do update set gross_krw=excluded.gross_krw,tax_mode=excluded.tax_mode where roompio.pms_settlement_drafts.status in ('draft','review_required') returning id into target;
   if not found then raise exception 'settlement is locked'; end if;
  else
   if role_name<>'owner' or task_row.status<>'approved' then raise exception 'owner required' using errcode='42501'; end if;
   amount:=(v->>'paid_krw')::bigint; reference:=trim(v->>'reference');
   if amount is null or amount<0 or amount>1000000000 or reference is null or length(reference) not between 1 and 100 or (v->>'ack') is distinct from 'external-record-only' then raise exception 'invalid external record'; end if;
   update roompio.pms_settlement_drafts set status='external_payment_recorded',external_paid_krw=amount,external_paid_at=now(),external_reference=reference
    where workspace_id=w and task_id=t and id=(v->>'settlement_id')::uuid and status in ('draft','review_required') returning id into target;
   if not found then raise exception 'settlement unavailable'; end if;
  end if;
  target:=coalesce(target,t);
 else
  raise exception 'unsupported command';
 end if;
 insert into roompio.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,a,target);
 return jsonb_build_object('id',target,'count',n);
end $$;
revoke all on function roompio_private.command(text,jsonb) from public,anon;
grant execute on function roompio_private.command(text,jsonb) to authenticated;
-- Exposed wrapper does not run as definer. Private function enforces every authorization.
create function public.pms_command(action text,payload jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select roompio_private.command(action,payload) $$;
revoke all on function public.pms_command(text,jsonb) from public,anon;
grant execute on function public.pms_command(text,jsonb) to authenticated;

-- Apply after operations.sql on the isolated staging Supabase project.

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('roompio-evidence','roompio-evidence',false,2097152,array['image/jpeg','image/png','image/webp']);
create table roompio.pms_task_evidence (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,task_id uuid not null,uploader_id uuid not null,
 storage_path text not null unique,created_at timestamptz not null default now(),
 foreign key(workspace_id,task_id,uploader_id) references roompio.pms_task_assignments(workspace_id,task_id,cleaner_id) on delete restrict
);
alter table roompio.pms_task_evidence enable row level security;
revoke all on roompio.pms_task_evidence from public,anon,authenticated;
grant select on roompio.pms_task_evidence to authenticated;
create policy pms_evidence_read on roompio.pms_task_evidence for select to authenticated
 using(roompio_private.has_role(workspace_id,array['owner','manager']) or (uploader_id=(select auth.uid()) and roompio_private.has_assignment(workspace_id,task_id)));
create function roompio_private.photo_allowed(path text,operation text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists (
 select 1 from roompio.pms_tasks t
 where t.workspace_id::text=split_part(path,'/',1) and t.id::text=split_part(path,'/',2)
 and path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
 and case
 when operation='read' then roompio_private.has_role(t.workspace_id,array['owner','manager']) or (split_part(path,'/',3)=auth.uid()::text and roompio_private.has_assignment(t.workspace_id,t.id))
 when operation='write' then
 (select count(*) from storage.objects o where o.bucket_id='roompio-evidence')<40
 and (select count(*) from storage.objects o where o.bucket_id='roompio-evidence' and split_part(o.name,'/',1)=t.workspace_id::text and split_part(o.name,'/',2)=t.id::text)<5
 and t.status='in_progress' and split_part(path,'/',3)=auth.uid()::text and roompio_private.has_role(t.workspace_id,array['cleaner']) and exists(select 1 from roompio.pms_task_assignments a where a.workspace_id=t.workspace_id and a.task_id=t.id and a.cleaner_id=auth.uid() and a.status='accepted')
 when operation='delete' then t.status='in_progress' and split_part(path,'/',3)=auth.uid()::text and roompio_private.has_assignment(t.workspace_id,t.id) and not exists(select 1 from roompio.pms_task_evidence e where e.storage_path=path)
 else false end)
$$;
revoke all on function roompio_private.photo_allowed(text,text) from public,anon;
grant execute on function roompio_private.photo_allowed(text,text) to authenticated;
create policy pms_storage_read on storage.objects for select to authenticated using(bucket_id='roompio-evidence' and roompio_private.photo_allowed(name,'read'));
create policy pms_storage_upload on storage.objects for insert to authenticated with check(bucket_id='roompio-evidence' and roompio_private.photo_allowed(name,'write'));
create policy pms_storage_delete_orphan on storage.objects for delete to authenticated using(bucket_id='roompio-evidence' and roompio_private.photo_allowed(name,'delete'));
create function roompio_private.attach_photo(v jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare w uuid:=(v->>'workspace_id')::uuid;t uuid:=(v->>'task_id')::uuid;path text:=v->>'storage_path';u uuid:=auth.uid();eid uuid;
begin
 if u is null or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from roompio.pms_memberships where workspace_id=w and user_id=u and active and role='cleaner' for update;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from roompio.pms_tasks where workspace_id=w and id=t and status='in_progress' for update;
 if not found or split_part(path,'/',1)<>w::text or split_part(path,'/',2)<>t::text or not roompio_private.photo_allowed(path,'write') then raise exception 'not authorized' using errcode='42501';end if;
 if not exists(select 1 from storage.objects where bucket_id='roompio-evidence' and name=path) then raise exception 'photo unavailable';end if;
 if (select count(*) from roompio.pms_task_evidence where workspace_id=w and task_id=t)>=5 then raise exception 'photo limit';end if;
 insert into roompio.pms_task_evidence(workspace_id,task_id,uploader_id,storage_path) values(w,t,u,path) returning id into eid;
 insert into roompio.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,'attach_photo',eid);
 return jsonb_build_object('id',eid);
end $$;
revoke all on function roompio_private.attach_photo(jsonb) from public,anon;
grant execute on function roompio_private.attach_photo(jsonb) to authenticated;
create or replace function public.pms_command(action text,payload jsonb) returns jsonb language sql security invoker set search_path='' as $$
 select case when action='attach_photo' then roompio_private.attach_photo(payload) else roompio_private.command(action,payload) end
$$;
revoke all on function public.pms_command(text,jsonb) from public,anon;
grant execute on function public.pms_command(text,jsonb) to authenticated;

-- Staging only; apply after storage.sql. No external calls inside DB.

alter table roompio.pms_reservations add column sync_review_required boolean not null default false;
create table roompio.pms_property_rules(
 workspace_id uuid not null, property_id uuid not null, cleaner_id uuid,
 enabled boolean not null default false,
 primary key(workspace_id,property_id),
 foreign key(workspace_id,property_id) references roompio.pms_properties(workspace_id,id),
 foreign key(workspace_id,cleaner_id) references roompio.pms_memberships(workspace_id,user_id)
);
alter table roompio.pms_property_rules enable row level security;
revoke all on roompio.pms_property_rules from public,anon,authenticated;
grant select on roompio.pms_property_rules to authenticated;
create policy pms_rule_read on roompio.pms_property_rules for select to authenticated using(roompio_private.has_role(workspace_id,array['owner','manager']));
create function roompio_private.auto_assign(w uuid,rid uuid) returns void
language plpgsql security definer set search_path='' as $$
declare t uuid; c uuid;
begin
 select j.id,ru.cleaner_id into t,c from roompio.pms_tasks j
 join roompio.pms_property_rules ru on ru.workspace_id=j.workspace_id and ru.property_id=j.property_id and ru.enabled
 join roompio.pms_memberships m on m.workspace_id=ru.workspace_id and m.user_id=ru.cleaner_id and m.active and m.role='cleaner'
 where j.workspace_id=w and j.reservation_id=rid and j.status='pending' and j.due_date >= (now() at time zone 'Asia/Seoul')::date
 and not exists(select 1 from roompio.pms_task_assignments x where x.workspace_id=w and x.task_id=j.id)
 for update of j;
 if t is null or c is null then return;end if;
 insert into roompio.pms_task_assignments(workspace_id,task_id,cleaner_id) values(w,t,c) on conflict do nothing;
 if found then update roompio.pms_tasks set status='assigned' where id=t;end if;
end $$;
revoke all on function roompio_private.auto_assign(uuid,uuid) from public,anon,authenticated,service_role;
-- Internal reservation mutation: never granted to API roles. User commands and service
-- feed transactions validate their caller and workspace/property before invoking it.
create or replace function roompio_private.save_booking(w uuid,p uuid,c text,ext text,ci date,co date) returns uuid
language plpgsql security definer set search_path='' as $$
declare rid uuid; old_row roompio.pms_reservations%rowtype; task_row roompio.pms_tasks%rowtype;
begin
 if c is null or c not in ('manual','airbnb','booking','trip','agoda','other') or ext is null or length(ext) not between 1 and 200 or ci is null or co is null or co<=ci or co-ci>730 then raise exception 'invalid reservation'; end if;
 perform 1 from roompio.pms_properties where workspace_id=w and id=p for update;
 if not found then raise exception 'property unavailable' using errcode='42501'; end if;
 select * into old_row from roompio.pms_reservations where workspace_id=w and property_id=p and channel=c and external_id=ext for update;
 if exists(select 1 from roompio.pms_reservations r where r.workspace_id=w and r.property_id=p and r.status='confirmed' and r.checkin<co and r.checkout>ci and (old_row.id is null or r.id<>old_row.id)) then
  raise exception 'overlapping reservation: review before importing' using errcode='23505';
 end if;
 if old_row.id is null then
  insert into roompio.pms_reservations(workspace_id,property_id,channel,external_id,checkin,checkout) values(w,p,c,ext,ci,co) returning id into rid;
 else
  rid:=old_row.id;
  update roompio.pms_reservations set checkin=ci,checkout=co,status='confirmed' where id=rid;
 end if;
 select * into task_row from roompio.pms_tasks where workspace_id=w and reservation_id=rid and kind='cleaning' for update;
 if task_row.id is null then
  if co >= (now() at time zone 'Asia/Seoul')::date then
   insert into roompio.pms_tasks(workspace_id,property_id,reservation_id,due_date,kind) values(w,p,rid,co,'cleaning');
  end if;
 elsif task_row.due_date<>co or old_row.status='cancelled' then
  if task_row.status in ('pending','cancelled') then
   update roompio.pms_tasks set due_date=co,status='pending' where id=task_row.id;
  elsif task_row.status='approved' then
   update roompio.pms_reservations set review_required=true where id=rid;
  else
   update roompio.pms_tasks set status='needs_review' where id=task_row.id;
   update roompio.pms_reservations set review_required=true where id=rid;
  end if;
 end if;
 perform roompio_private.auto_assign(w,rid);
 return rid;
end $$;
revoke all on function roompio_private.save_booking(uuid,uuid,text,text,date,date) from public,anon,authenticated,service_role;
create function roompio_private.configure_rule(v jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); w uuid:=(v->>'workspace_id')::uuid; p uuid:=(v->>'property_id')::uuid; c uuid:=nullif(v->>'cleaner_id','')::uuid;
begin
 if u is null or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from roompio.pms_memberships where workspace_id=w and user_id=u and active and role in ('owner','manager') for update;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 if not exists(select 1 from roompio.pms_properties where workspace_id=w and id=p) then raise exception 'property unavailable' using errcode='42501';end if;
 if c is not null and not exists(select 1 from roompio.pms_memberships where workspace_id=w and user_id=c and active and role='cleaner') then raise exception 'cleaner unavailable';end if;
 insert into roompio.pms_property_rules(workspace_id,property_id,cleaner_id,enabled) values(w,p,c,c is not null)
 on conflict(workspace_id,property_id) do update set cleaner_id=excluded.cleaner_id,enabled=excluded.enabled;
 insert into roompio.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,'configure_rule',p);
 return jsonb_build_object('id',p);
end $$;
revoke all on function roompio_private.configure_rule(jsonb) from public,anon;
grant execute on function roompio_private.configure_rule(jsonb) to authenticated;
create table roompio.pms_calendar_connections(
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null,property_id uuid not null,
 channel text not null check(channel in ('airbnb','booking')),
 enabled boolean not null default true, status text not null default 'ready' check(status in ('ready','empty','error','disabled')),
 next_sync_at timestamptz not null default now(),last_synced_at timestamptz,last_count int not null default 0,last_error text,
 lease_id uuid,lease_until timestamptz,
 foreign key(workspace_id,property_id) references roompio.pms_properties(workspace_id,id),
 unique(workspace_id,property_id,channel),unique(workspace_id,id)
);
create index pms_feed_due on roompio.pms_calendar_connections(next_sync_at) where enabled;
alter table roompio.pms_calendar_connections enable row level security;
revoke all on roompio.pms_calendar_connections from public,anon,authenticated;
grant select on roompio.pms_calendar_connections to authenticated;
create policy pms_feed_read on roompio.pms_calendar_connections for select to authenticated using(roompio_private.has_role(workspace_id,array['owner','manager']));
create table roompio_private.calendar_secrets(
 connection_id uuid primary key references roompio.pms_calendar_connections(id) on delete restrict,
 ciphertext text not null check(length(ciphertext) between 40 and 4096)
);
alter table roompio_private.calendar_secrets enable row level security;
revoke all on roompio_private.calendar_secrets from public,anon,authenticated,service_role;
-- Caller of this helper has locked the feed and checked ownership (or a service lease).
create function roompio_private.apply_feed(w uuid,p uuid,c text,events jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare e jsonb;n int:=0;
begin
 if jsonb_typeof(events) is distinct from 'array' or jsonb_array_length(events)>200 then raise exception 'invalid events';end if;
 if c not in ('airbnb','booking') then raise exception 'invalid channel';end if;
 perform 1 from roompio.pms_properties where workspace_id=w and id=p for update;
 if not found then raise exception 'property unavailable';end if;
 for e in select value from jsonb_array_elements(events) loop
  perform roompio_private.save_booking(w,p,c,e->>'uid',(e->>'checkin')::date,(e->>'checkout')::date);
  n:=n+1;
 end loop;
 -- Missing feed entries are a REVIEW signal, never automatic cancellations.
 if n>0 then
  update roompio.pms_reservations r set sync_review_required=not exists(select 1 from jsonb_array_elements(events) as item(value) where item.value->>'uid'=r.external_id)
  where r.workspace_id=w and r.property_id=p and r.channel=c and r.status='confirmed' and r.checkout>=(now() at time zone 'Asia/Seoul')::date;
 end if;
 return n;
end $$;
revoke all on function roompio_private.apply_feed(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
create function roompio_private.save_feed(v jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();w uuid:=(v->>'workspace_id')::uuid;p uuid:=(v->>'property_id')::uuid;c text:=v->>'channel'; encrypted text:=v->>'ciphertext'; fid uuid;n int;
begin
 if u is null or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from roompio.pms_memberships where workspace_id=w and user_id=u and active and role in ('owner','manager') for update;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 if c is null or c not in ('airbnb','booking') or encrypted is null or length(encrypted) not between 40 and 4096 or encrypted !~ '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' then raise exception 'invalid feed';end if;
 if not exists(select 1 from roompio.pms_properties where workspace_id=w and id=p) then raise exception 'property unavailable' using errcode='42501';end if;
 insert into roompio.pms_calendar_connections(workspace_id,property_id,channel) values(w,p,c)
 on conflict(workspace_id,property_id,channel) do update set enabled=true,lease_id=null,lease_until=null returning id into fid;
 insert into roompio_private.calendar_secrets(connection_id,ciphertext) values(fid,encrypted) on conflict(connection_id) do update set ciphertext=excluded.ciphertext;
 n:=roompio_private.apply_feed(w,p,c,v->'events');
 update roompio.pms_calendar_connections set status=case when n=0 then 'empty' else 'ready' end,last_count=n,last_synced_at=now(),last_error=null,next_sync_at=now()+interval '30 minutes' where id=fid;
 insert into roompio.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,'save_feed',fid);
 return jsonb_build_object('id',fid,'count',n);
end $$;
revoke all on function roompio_private.save_feed(jsonb) from public,anon;
grant execute on function roompio_private.save_feed(jsonb) to authenticated;
create function public.pms_save_feed(payload jsonb) returns jsonb
language sql security invoker set search_path='' as $$select roompio_private.save_feed(payload)$$;
revoke all on function public.pms_save_feed(jsonb) from public,anon;
grant execute on function public.pms_save_feed(jsonb) to authenticated;
create function roompio_private.disable_feed(v jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();w uuid:=(v->>'workspace_id')::uuid;f uuid:=(v->>'connection_id')::uuid;
begin
 if u is null or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from roompio.pms_memberships where workspace_id=w and user_id=u and active and role in ('owner','manager') for update;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 update roompio.pms_calendar_connections set enabled=false,status='disabled',lease_id=null,lease_until=null where workspace_id=w and id=f;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 delete from roompio_private.calendar_secrets where connection_id=f;
 insert into roompio.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,'disable_feed',f);
 return jsonb_build_object('id',f);
end $$;
revoke all on function roompio_private.disable_feed(jsonb) from public,anon;
grant execute on function roompio_private.disable_feed(jsonb) to authenticated;
-- Replaced wrapper dispatches approved authenticated commands only.
create or replace function public.pms_command(action text,payload jsonb) returns jsonb language sql security invoker set search_path='' as $$
 select case when action='attach_photo' then roompio_private.attach_photo(payload)
 when action='configure_rule' then roompio_private.configure_rule(payload)
 when action='disable_feed' then roompio_private.disable_feed(payload)
 else roompio_private.command(action,payload) end
$$;
revoke all on function public.pms_command(text,jsonb) from public,anon;
grant execute on function public.pms_command(text,jsonb) to authenticated;
-- Server-only queue: no auth user, explicit execute grant to service_role only.
create function roompio_private.claim_feeds(max_count integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 with due as (
  select f.id from roompio.pms_calendar_connections f join roompio_private.calendar_secrets s on s.connection_id=f.id
  where f.enabled and f.next_sync_at<=now() and (f.lease_until is null or f.lease_until<now())
  order by f.next_sync_at limit least(greatest(coalesce(max_count,1),1),3) for update of f skip locked
 ), claimed as (
  update roompio.pms_calendar_connections f set lease_id=gen_random_uuid(),lease_until=now()+interval '3 minutes'
  from due where f.id=due.id returning f.id,f.workspace_id,f.property_id,f.channel,f.lease_id
 )
 select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('ciphertext',s.ciphertext)),'[]'::jsonb) into result from claimed c join roompio_private.calendar_secrets s on s.connection_id=c.id;
 return result;
end $$;
revoke all on function roompio_private.claim_feeds(integer) from public,anon,authenticated;
revoke all on function roompio_private.claim_feeds(integer) from service_role;
create function public.pms_claim_feeds(max_count integer) returns jsonb language sql security invoker set search_path='' as $$select roompio_private.claim_feeds(max_count)$$;
revoke all on function public.pms_claim_feeds(integer) from public,anon,authenticated;
revoke all on function public.pms_claim_feeds(integer) from service_role;
create function roompio_private.finish_feed(v jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare f roompio.pms_calendar_connections%rowtype;n int:=0;err text:=v->>'error';
begin
 select * into f from roompio.pms_calendar_connections where id=(v->>'connection_id')::uuid and lease_id=(v->>'lease_id')::uuid and enabled and lease_until>now() for update;
 if not found then raise exception 'lease unavailable' using errcode='42501';end if;
 if err is not null then
  if err not in ('feed_failed','reservation_conflict','invalid_feed') then err:='feed_failed';end if;
  update roompio.pms_calendar_connections set status='error',last_error=err,next_sync_at=now()+interval '1 hour',lease_id=null,lease_until=null where id=f.id;
 else
  n:=roompio_private.apply_feed(f.workspace_id,f.property_id,f.channel,v->'events');
  update roompio.pms_calendar_connections set status=case when n=0 then 'empty' else 'ready' end,last_error=null,last_count=n,last_synced_at=now(),next_sync_at=now()+interval '30 minutes',lease_id=null,lease_until=null where id=f.id;
 end if;
 return jsonb_build_object('count',n);
end $$;
revoke all on function roompio_private.finish_feed(jsonb) from public,anon,authenticated;
revoke all on function roompio_private.finish_feed(jsonb) from service_role;
create function public.pms_finish_feed(payload jsonb) returns jsonb language sql security invoker set search_path='' as $$select roompio_private.finish_feed(payload)$$;
revoke all on function public.pms_finish_feed(jsonb) from public,anon,authenticated;
revoke all on function public.pms_finish_feed(jsonb) from service_role;

create view public.pms_workspaces with (security_invoker=true) as select * from roompio.pms_workspaces;
revoke all on public.pms_workspaces from public,anon,authenticated,service_role;
grant select on public.pms_workspaces to authenticated;
create view public.pms_memberships with (security_invoker=true) as select * from roompio.pms_memberships;
revoke all on public.pms_memberships from public,anon,authenticated,service_role;
grant select on public.pms_memberships to authenticated;
create view public.pms_properties with (security_invoker=true) as select * from roompio.pms_properties;
revoke all on public.pms_properties from public,anon,authenticated,service_role;
grant select on public.pms_properties to authenticated;
create view public.pms_reservations with (security_invoker=true) as select * from roompio.pms_reservations;
revoke all on public.pms_reservations from public,anon,authenticated,service_role;
grant select on public.pms_reservations to authenticated;
create view public.pms_tasks with (security_invoker=true) as select * from roompio.pms_tasks;
revoke all on public.pms_tasks from public,anon,authenticated,service_role;
grant select on public.pms_tasks to authenticated;
create view public.pms_task_assignments with (security_invoker=true) as select * from roompio.pms_task_assignments;
revoke all on public.pms_task_assignments from public,anon,authenticated,service_role;
grant select on public.pms_task_assignments to authenticated;
create view public.pms_settlement_drafts with (security_invoker=true) as select * from roompio.pms_settlement_drafts;
revoke all on public.pms_settlement_drafts from public,anon,authenticated,service_role;
grant select on public.pms_settlement_drafts to authenticated;
create view public.pms_audit with (security_invoker=true) as select * from roompio.pms_audit;
revoke all on public.pms_audit from public,anon,authenticated,service_role;
grant select on public.pms_audit to authenticated;
create view public.pms_task_evidence with (security_invoker=true) as select * from roompio.pms_task_evidence;
revoke all on public.pms_task_evidence from public,anon,authenticated,service_role;
grant select on public.pms_task_evidence to authenticated;
create view public.pms_property_rules with (security_invoker=true) as select * from roompio.pms_property_rules;
revoke all on public.pms_property_rules from public,anon,authenticated,service_role;
grant select on public.pms_property_rules to authenticated;
create view public.pms_calendar_connections with (security_invoker=true) as select id,workspace_id,property_id,channel,enabled,status,next_sync_at,last_synced_at,last_count,last_error from roompio.pms_calendar_connections;
revoke all on public.pms_calendar_connections from public,anon,authenticated,service_role;
grant select on public.pms_calendar_connections to authenticated;
-- Default Supabase grants can include API roles. Explicitly deny all secret-table access.
revoke all on all tables in schema roompio_private from public,anon,authenticated,service_role;
revoke all on schema roompio_private from service_role;
-- No shared-project scheduled job, and no service-role secret in the application.
revoke all on function public.pms_claim_feeds(integer),public.pms_finish_feed(jsonb) from public,anon,authenticated,service_role;
notify pgrst, 'reload schema';
commit;
