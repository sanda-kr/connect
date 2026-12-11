-- Staging only; apply after storage.sql. No external calls inside DB.
begin;
alter table public.pms_reservations add column sync_review_required boolean not null default false;
create table public.pms_property_rules(
 workspace_id uuid not null, property_id uuid not null, cleaner_id uuid,
 enabled boolean not null default false,
 primary key(workspace_id,property_id),
 foreign key(workspace_id,property_id) references public.pms_properties(workspace_id,id),
 foreign key(workspace_id,cleaner_id) references public.pms_memberships(workspace_id,user_id)
);
alter table public.pms_property_rules enable row level security;
revoke all on public.pms_property_rules from public,anon,authenticated;
grant select on public.pms_property_rules to authenticated;
create policy pms_rule_read on public.pms_property_rules for select to authenticated using(connect_private.has_role(workspace_id,array['owner','manager']));
create function connect_private.auto_assign(w uuid,rid uuid) returns void
language plpgsql security definer set search_path='' as $$
declare t uuid; c uuid;
begin
 select j.id,ru.cleaner_id into t,c from public.pms_tasks j
 join public.pms_property_rules ru on ru.workspace_id=j.workspace_id and ru.property_id=j.property_id and ru.enabled
 join public.pms_memberships m on m.workspace_id=ru.workspace_id and m.user_id=ru.cleaner_id and m.active and m.role='cleaner'
 where j.workspace_id=w and j.reservation_id=rid and j.status='pending' and j.due_date >= (now() at time zone 'Asia/Seoul')::date
 and not exists(select 1 from public.pms_task_assignments x where x.workspace_id=w and x.task_id=j.id)
 for update of j;
 if t is null or c is null then return;end if;
 insert into public.pms_task_assignments(workspace_id,task_id,cleaner_id) values(w,t,c) on conflict do nothing;
 if found then update public.pms_tasks set status='assigned' where id=t;end if;
end $$;
revoke all on function connect_private.auto_assign(uuid,uuid) from public,anon,authenticated,service_role;
-- Internal reservation mutation: never granted to API roles. User commands and service
-- feed transactions validate their caller and workspace/property before invoking it.
create or replace function connect_private.save_booking(w uuid,p uuid,c text,ext text,ci date,co date) returns uuid
language plpgsql security definer set search_path='' as $$
declare rid uuid; old_row public.pms_reservations%rowtype; task_row public.pms_tasks%rowtype;
begin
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
 perform connect_private.auto_assign(w,rid);
 return rid;
end $$;
revoke all on function connect_private.save_booking(uuid,uuid,text,text,date,date) from public,anon,authenticated,service_role;
create function connect_private.configure_rule(v jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); w uuid:=(v->>'workspace_id')::uuid; p uuid:=(v->>'property_id')::uuid; c uuid:=nullif(v->>'cleaner_id','')::uuid;
begin
 if u is null or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from public.pms_memberships where workspace_id=w and user_id=u and active and role in ('owner','manager') for update;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 if not exists(select 1 from public.pms_properties where workspace_id=w and id=p) then raise exception 'property unavailable' using errcode='42501';end if;
 if c is not null and not exists(select 1 from public.pms_memberships where workspace_id=w and user_id=c and active and role='cleaner') then raise exception 'cleaner unavailable';end if;
 insert into public.pms_property_rules(workspace_id,property_id,cleaner_id,enabled) values(w,p,c,c is not null)
 on conflict(workspace_id,property_id) do update set cleaner_id=excluded.cleaner_id,enabled=excluded.enabled;
 insert into public.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,'configure_rule',p);
 return jsonb_build_object('id',p);
end $$;
revoke all on function connect_private.configure_rule(jsonb) from public,anon;
grant execute on function connect_private.configure_rule(jsonb) to authenticated;
create table public.pms_calendar_connections(
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null,property_id uuid not null,
 channel text not null check(channel in ('airbnb','booking')),
 enabled boolean not null default true, status text not null default 'ready' check(status in ('ready','empty','error','disabled')),
 next_sync_at timestamptz not null default now(),last_synced_at timestamptz,last_count int not null default 0,last_error text,
 lease_id uuid,lease_until timestamptz,
 foreign key(workspace_id,property_id) references public.pms_properties(workspace_id,id),
 unique(workspace_id,property_id,channel),unique(workspace_id,id)
);
create index pms_feed_due on public.pms_calendar_connections(next_sync_at) where enabled;
alter table public.pms_calendar_connections enable row level security;
revoke all on public.pms_calendar_connections from public,anon,authenticated;
grant select on public.pms_calendar_connections to authenticated;
create policy pms_feed_read on public.pms_calendar_connections for select to authenticated using(connect_private.has_role(workspace_id,array['owner','manager']));
create table connect_private.calendar_secrets(
 connection_id uuid primary key references public.pms_calendar_connections(id) on delete restrict,
 ciphertext text not null check(length(ciphertext) between 40 and 4096)
);
alter table connect_private.calendar_secrets enable row level security;
revoke all on connect_private.calendar_secrets from public,anon,authenticated,service_role;
-- Caller of this helper has locked the feed and checked ownership (or a service lease).
create function connect_private.apply_feed(w uuid,p uuid,c text,events jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare e jsonb;n int:=0;
begin
 if jsonb_typeof(events) is distinct from 'array' or jsonb_array_length(events)>200 then raise exception 'invalid events';end if;
 if c not in ('airbnb','booking') then raise exception 'invalid channel';end if;
 perform 1 from public.pms_properties where workspace_id=w and id=p for update;
 if not found then raise exception 'property unavailable';end if;
 for e in select value from jsonb_array_elements(events) loop
  perform connect_private.save_booking(w,p,c,e->>'uid',(e->>'checkin')::date,(e->>'checkout')::date);
  n:=n+1;
 end loop;
 -- Missing feed entries are a REVIEW signal, never automatic cancellations.
 if n>0 then
  update public.pms_reservations r set sync_review_required=not exists(select 1 from jsonb_array_elements(events) as item(value) where item.value->>'uid'=r.external_id)
  where r.workspace_id=w and r.property_id=p and r.channel=c and r.status='confirmed' and r.checkout>=(now() at time zone 'Asia/Seoul')::date;
 end if;
 return n;
end $$;
revoke all on function connect_private.apply_feed(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
create function connect_private.save_feed(v jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();w uuid:=(v->>'workspace_id')::uuid;p uuid:=(v->>'property_id')::uuid;c text:=v->>'channel'; encrypted text:=v->>'ciphertext'; fid uuid;n int;
begin
 if u is null or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from public.pms_memberships where workspace_id=w and user_id=u and active and role in ('owner','manager') for update;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 if c is null or c not in ('airbnb','booking') or encrypted is null or length(encrypted) not between 40 and 4096 or encrypted !~ '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' then raise exception 'invalid feed';end if;
 if not exists(select 1 from public.pms_properties where workspace_id=w and id=p) then raise exception 'property unavailable' using errcode='42501';end if;
 insert into public.pms_calendar_connections(workspace_id,property_id,channel) values(w,p,c)
 on conflict(workspace_id,property_id,channel) do update set enabled=true,lease_id=null,lease_until=null returning id into fid;
 insert into connect_private.calendar_secrets(connection_id,ciphertext) values(fid,encrypted) on conflict(connection_id) do update set ciphertext=excluded.ciphertext;
 n:=connect_private.apply_feed(w,p,c,v->'events');
 update public.pms_calendar_connections set status=case when n=0 then 'empty' else 'ready' end,last_count=n,last_synced_at=now(),last_error=null,next_sync_at=now()+interval '30 minutes' where id=fid;
 insert into public.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,'save_feed',fid);
 return jsonb_build_object('id',fid,'count',n);
end $$;
revoke all on function connect_private.save_feed(jsonb) from public,anon;
grant execute on function connect_private.save_feed(jsonb) to authenticated;
create function public.pms_save_feed(payload jsonb) returns jsonb
language sql security invoker set search_path='' as $$select connect_private.save_feed(payload)$$;
revoke all on function public.pms_save_feed(jsonb) from public,anon;
grant execute on function public.pms_save_feed(jsonb) to authenticated;
create function connect_private.disable_feed(v jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();w uuid:=(v->>'workspace_id')::uuid;f uuid:=(v->>'connection_id')::uuid;
begin
 if u is null or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from public.pms_memberships where workspace_id=w and user_id=u and active and role in ('owner','manager') for update;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 update public.pms_calendar_connections set enabled=false,status='disabled',lease_id=null,lease_until=null where workspace_id=w and id=f;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 delete from connect_private.calendar_secrets where connection_id=f;
 insert into public.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,'disable_feed',f);
 return jsonb_build_object('id',f);
end $$;
revoke all on function connect_private.disable_feed(jsonb) from public,anon;
grant execute on function connect_private.disable_feed(jsonb) to authenticated;
-- Replaced wrapper dispatches approved authenticated commands only.
create or replace function public.pms_command(action text,payload jsonb) returns jsonb language sql security invoker set search_path='' as $$
 select case when action='attach_photo' then connect_private.attach_photo(payload)
 when action='configure_rule' then connect_private.configure_rule(payload)
 when action='disable_feed' then connect_private.disable_feed(payload)
 else connect_private.command(action,payload) end
$$;
revoke all on function public.pms_command(text,jsonb) from public,anon;
grant execute on function public.pms_command(text,jsonb) to authenticated;
-- Server-only queue: no auth user, explicit execute grant to service_role only.
grant usage on schema connect_private to service_role;
create function connect_private.claim_feeds(max_count integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 with due as (
  select f.id from public.pms_calendar_connections f join connect_private.calendar_secrets s on s.connection_id=f.id
  where f.enabled and f.next_sync_at<=now() and (f.lease_until is null or f.lease_until<now())
  order by f.next_sync_at limit least(greatest(coalesce(max_count,1),1),3) for update of f skip locked
 ), claimed as (
  update public.pms_calendar_connections f set lease_id=gen_random_uuid(),lease_until=now()+interval '3 minutes'
  from due where f.id=due.id returning f.id,f.workspace_id,f.property_id,f.channel,f.lease_id
 )
 select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('ciphertext',s.ciphertext)),'[]'::jsonb) into result from claimed c join connect_private.calendar_secrets s on s.connection_id=c.id;
 return result;
end $$;
revoke all on function connect_private.claim_feeds(integer) from public,anon,authenticated;
grant execute on function connect_private.claim_feeds(integer) to service_role;
create function public.pms_claim_feeds(max_count integer) returns jsonb language sql security invoker set search_path='' as $$select connect_private.claim_feeds(max_count)$$;
revoke all on function public.pms_claim_feeds(integer) from public,anon,authenticated;
grant execute on function public.pms_claim_feeds(integer) to service_role;
create function connect_private.finish_feed(v jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare f public.pms_calendar_connections%rowtype;n int:=0;err text:=v->>'error';
begin
 select * into f from public.pms_calendar_connections where id=(v->>'connection_id')::uuid and lease_id=(v->>'lease_id')::uuid and enabled and lease_until>now() for update;
 if not found then raise exception 'lease unavailable' using errcode='42501';end if;
 if err is not null then
  if err not in ('feed_failed','reservation_conflict','invalid_feed') then err:='feed_failed';end if;
  update public.pms_calendar_connections set status='error',last_error=err,next_sync_at=now()+interval '1 hour',lease_id=null,lease_until=null where id=f.id;
 else
  n:=connect_private.apply_feed(f.workspace_id,f.property_id,f.channel,v->'events');
  update public.pms_calendar_connections set status=case when n=0 then 'empty' else 'ready' end,last_error=null,last_count=n,last_synced_at=now(),next_sync_at=now()+interval '30 minutes',lease_id=null,lease_until=null where id=f.id;
 end if;
 return jsonb_build_object('count',n);
end $$;
revoke all on function connect_private.finish_feed(jsonb) from public,anon,authenticated;
grant execute on function connect_private.finish_feed(jsonb) to service_role;
create function public.pms_finish_feed(payload jsonb) returns jsonb language sql security invoker set search_path='' as $$select connect_private.finish_feed(payload)$$;
revoke all on function public.pms_finish_feed(jsonb) from public,anon,authenticated;
grant execute on function public.pms_finish_feed(jsonb) to service_role;
commit;
