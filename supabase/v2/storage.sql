-- Apply after operations.sql on the isolated staging Supabase project.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('pms-evidence','pms-evidence',false,5242880,array['image/jpeg','image/png','image/webp']);
create table public.pms_task_evidence (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,task_id uuid not null,uploader_id uuid not null,
 storage_path text not null unique,created_at timestamptz not null default now(),
 foreign key(workspace_id,task_id,uploader_id) references public.pms_task_assignments(workspace_id,task_id,cleaner_id) on delete restrict
);
alter table public.pms_task_evidence enable row level security;
revoke all on public.pms_task_evidence from public,anon,authenticated;
grant select on public.pms_task_evidence to authenticated;
create policy pms_evidence_read on public.pms_task_evidence for select to authenticated
 using(connect_private.has_role(workspace_id,array['owner','manager']) or (uploader_id=(select auth.uid()) and connect_private.has_assignment(workspace_id,task_id)));
create function connect_private.photo_allowed(path text,operation text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists (
 select 1 from public.pms_tasks t
 where t.workspace_id::text=split_part(path,'/',1) and t.id::text=split_part(path,'/',2)
 and path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
 and case
 when operation='read' then connect_private.has_role(t.workspace_id,array['owner','manager']) or (split_part(path,'/',3)=auth.uid()::text and connect_private.has_assignment(t.workspace_id,t.id))
 when operation='write' then t.status='in_progress' and split_part(path,'/',3)=auth.uid()::text and connect_private.has_role(t.workspace_id,array['cleaner']) and exists(select 1 from public.pms_task_assignments a where a.workspace_id=t.workspace_id and a.task_id=t.id and a.cleaner_id=auth.uid() and a.status='accepted')
 when operation='delete' then t.status='in_progress' and split_part(path,'/',3)=auth.uid()::text and connect_private.has_assignment(t.workspace_id,t.id) and not exists(select 1 from public.pms_task_evidence e where e.storage_path=path)
 else false end)
$$;
revoke all on function connect_private.photo_allowed(text,text) from public,anon;
grant execute on function connect_private.photo_allowed(text,text) to authenticated;
create policy pms_storage_read on storage.objects for select to authenticated using(bucket_id='pms-evidence' and connect_private.photo_allowed(name,'read'));
create policy pms_storage_upload on storage.objects for insert to authenticated with check(bucket_id='pms-evidence' and connect_private.photo_allowed(name,'write'));
create policy pms_storage_delete_orphan on storage.objects for delete to authenticated using(bucket_id='pms-evidence' and connect_private.photo_allowed(name,'delete'));
create function connect_private.attach_photo(v jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare w uuid:=(v->>'workspace_id')::uuid;t uuid:=(v->>'task_id')::uuid;path text:=v->>'storage_path';u uuid:=auth.uid();eid uuid;
begin
 if u is null or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from public.pms_memberships where workspace_id=w and user_id=u and active and role='cleaner' for update;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from public.pms_tasks where workspace_id=w and id=t and status='in_progress' for update;
 if not found or split_part(path,'/',1)<>w::text or split_part(path,'/',2)<>t::text or not connect_private.photo_allowed(path,'write') then raise exception 'not authorized' using errcode='42501';end if;
 if not exists(select 1 from storage.objects where bucket_id='pms-evidence' and name=path) then raise exception 'photo unavailable';end if;
 if (select count(*) from public.pms_task_evidence where workspace_id=w and task_id=t)>=20 then raise exception 'photo limit';end if;
 insert into public.pms_task_evidence(workspace_id,task_id,uploader_id,storage_path) values(w,t,u,path) returning id into eid;
 insert into public.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,'attach_photo',eid);
 return jsonb_build_object('id',eid);
end $$;
revoke all on function connect_private.attach_photo(jsonb) from public,anon;
grant execute on function connect_private.attach_photo(jsonb) to authenticated;
create or replace function public.pms_command(action text,payload jsonb) returns jsonb language sql security invoker set search_path='' as $$
 select case when action='attach_photo' then connect_private.attach_photo(payload) else connect_private.command(action,payload) end
$$;
revoke all on function public.pms_command(text,jsonb) from public,anon;
grant execute on function public.pms_command(text,jsonb) to authenticated;
commit;
