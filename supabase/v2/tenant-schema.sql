-- Staging-only, additive v2 candidate. DO NOT run against existing production.
-- Requires a separate Supabase staging project. Not a complete migration of legacy data.
begin;
create schema if not exists connect_private;
revoke all on schema connect_private from public, anon, authenticated;
grant usage on schema connect_private to authenticated;
create table public.pms_workspaces (
 id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 100),
 created_at timestamptz not null default now()
);
create table public.pms_memberships (
 workspace_id uuid not null references public.pms_workspaces(id) on delete restrict,
 user_id uuid not null references auth.users(id) on delete restrict,
 role text not null check(role in ('owner','manager','cleaner','accountant')),
 active boolean not null default true, primary key(workspace_id,user_id)
);
create table public.pms_properties (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.pms_workspaces(id) on delete restrict,
 name text not null check(length(trim(name)) between 1 and 150), timezone text not null default 'Asia/Seoul',
 unique(workspace_id,id)
);
create table public.pms_reservations (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null, property_id uuid not null,
 channel text not null, external_id text not null, checkin date not null, checkout date not null,
 status text not null default 'confirmed' check(status in ('confirmed','cancelled')),
 check(checkout>checkin),
 foreign key(workspace_id,property_id) references public.pms_properties(workspace_id,id) on delete restrict,
 unique(workspace_id,property_id,channel,external_id),
 unique(workspace_id,property_id,id)
);
create table public.pms_tasks (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null, property_id uuid not null,
 reservation_id uuid, due_date date not null, kind text not null default 'cleaning',
 status text not null default 'pending' check(status in ('pending','assigned','in_progress','submitted','approved','needs_review','cancelled')),
 foreign key(workspace_id,property_id) references public.pms_properties(workspace_id,id) on delete restrict,
 foreign key(workspace_id,property_id,reservation_id) references public.pms_reservations(workspace_id,property_id,id) on delete restrict,
 unique(workspace_id,id), unique(workspace_id,reservation_id,kind)
);
create table public.pms_task_assignments (
 workspace_id uuid not null, task_id uuid not null, cleaner_id uuid not null,
 status text not null default 'offered' check(status in ('offered','accepted','declined','revoked')),
 primary key(workspace_id,task_id,cleaner_id),
 foreign key(workspace_id,task_id) references public.pms_tasks(workspace_id,id) on delete restrict,
 foreign key(workspace_id,cleaner_id) references public.pms_memberships(workspace_id,user_id) on delete restrict
);
create table public.pms_settlement_drafts (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null, task_id uuid not null, cleaner_id uuid not null,
 gross_krw bigint not null check(gross_krw between 0 and 1000000000),
 tax_mode text not null check(tax_mode in ('unclassified','business_income_candidate','no_withholding_candidate')),
 status text not null default 'draft' check(status in ('draft','review_required')),
 foreign key(workspace_id,task_id,cleaner_id) references public.pms_task_assignments(workspace_id,task_id,cleaner_id) on delete restrict,
 unique(workspace_id,task_id,cleaner_id)
);
create index pms_memberships_user_idx on public.pms_memberships(user_id,workspace_id) where active;
create index pms_tasks_property_idx on public.pms_tasks(workspace_id,property_id,due_date);
create index pms_assignments_cleaner_idx on public.pms_task_assignments(cleaner_id,workspace_id,task_id);
create index pms_reservations_property_idx on public.pms_reservations(workspace_id,property_id,checkin);
-- Functions live in a non-exposed schema, fixed search_path, auth.uid() only; avoid recursive RLS.
create function connect_private.has_role(w uuid, roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.pms_memberships m where m.workspace_id=w and m.user_id=(select auth.uid()) and m.active and m.role=any(roles))
$$;
create function connect_private.has_assignment(w uuid,t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select connect_private.has_role(w,array['cleaner']) and exists(select 1 from public.pms_task_assignments a where a.workspace_id=w and a.task_id=t and a.cleaner_id=(select auth.uid()) and a.status in ('offered','accepted'))
$$;
create function connect_private.can_read_property(w uuid,p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select connect_private.has_role(w,array['owner','manager','accountant']) or
 exists(select 1 from public.pms_tasks t where t.workspace_id=w and t.property_id=p and connect_private.has_assignment(w,t.id))
$$;
revoke all on function connect_private.has_role(uuid,text[]) from public, anon;
revoke all on function connect_private.has_assignment(uuid,uuid) from public, anon;
revoke all on function connect_private.can_read_property(uuid,uuid) from public, anon;
grant execute on function connect_private.has_role(uuid,text[]),connect_private.has_assignment(uuid,uuid),connect_private.can_read_property(uuid,uuid) to authenticated;
-- Read-only data API initially. Mutation APIs will be implemented as reviewed transactional RPCs.
-- No authenticated direct writes, including membership/role escalation.
do $$ declare t text; begin
 foreach t in array array['pms_workspaces','pms_memberships','pms_properties','pms_reservations','pms_tasks','pms_task_assignments','pms_settlement_drafts'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on table public.%I from public, anon, authenticated',t);
  execute format('grant select on table public.%I to authenticated',t);
 end loop;
end $$;
create policy pms_workspace_read on public.pms_workspaces for select to authenticated
 using(connect_private.has_role(id,array['owner','manager','cleaner','accountant']));
create policy pms_membership_read on public.pms_memberships for select to authenticated
 using((user_id=(select auth.uid()) and active) or connect_private.has_role(workspace_id,array['owner','manager']));
create policy pms_property_read on public.pms_properties for select to authenticated
 using(connect_private.can_read_property(workspace_id,id));
create policy pms_reservation_read on public.pms_reservations for select to authenticated
 using(connect_private.has_role(workspace_id,array['owner','manager','accountant']));
create policy pms_task_read on public.pms_tasks for select to authenticated
 using(connect_private.has_role(workspace_id,array['owner','manager']) or connect_private.has_assignment(workspace_id,id));
create policy pms_assignment_read on public.pms_task_assignments for select to authenticated
 using(connect_private.has_role(workspace_id,array['owner','manager']) or (cleaner_id=(select auth.uid()) and connect_private.has_assignment(workspace_id,task_id)));
create policy pms_settlement_read on public.pms_settlement_drafts for select to authenticated
 using(connect_private.has_role(workspace_id,array['owner','accountant']) or (cleaner_id=(select auth.uid()) and connect_private.has_role(workspace_id,array['cleaner'])));
commit;
