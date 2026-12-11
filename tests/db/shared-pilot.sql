\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,email_confirmed_at) values ('77777777-7777-4777-8777-777777777777','unapproved@example.test',now());
create function pg_temp.assert_true(condition boolean,label text) returns void language plpgsql as $$begin if condition is distinct from true then raise exception 'assertion failed: %',label;end if;end$$;
create function pg_temp.denied(query text) returns boolean language plpgsql as $$begin execute query;return false;exception when insufficient_privilege then return true;end$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','77777777-7777-4777-8777-777777777777',true);
select pg_temp.assert_true(pg_temp.denied($q$select public.pms_command('create_workspace','{"name":"unapproved"}')$q$),'unapproved owner denied');
select pg_temp.assert_true((select count(*)=0 from public.pms_workspaces),'unapproved user has no workspaces');
select pg_temp.assert_true(pg_temp.denied('select * from roompio_private.pilot_owners'),'private owner allowlist hidden');
reset role;
set local role service_role;
select pg_temp.assert_true(pg_temp.denied('select public.pms_claim_feeds(3)'),'shared service key scheduler disabled');
reset role;
select pg_temp.assert_true((select not public and file_size_limit=2097152 from storage.buckets where id='roompio-evidence'),'private bucket cap');
select pg_temp.assert_true((select count(*)=11 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='roompio' and c.relkind='r' and c.relrowsecurity),'eleven roompio data tables with RLS');
rollback;
