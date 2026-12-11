\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('11111111-1111-4111-8111-111111111111','auto-owner@example.test',now()),
 ('22222222-2222-4222-8222-222222222222','auto-cleaner@example.test',now()),
 ('33333333-3333-4333-8333-333333333333','auto-other@example.test',now());
create function pg_temp.assert_true(condition boolean,label text) returns void language plpgsql as $$begin if condition is distinct from true then raise exception 'assertion failed: %',label;end if;end$$;
create function pg_temp.denied(query text) returns boolean language plpgsql as $$begin execute query;return false;exception when insufficient_privilege then return true;end$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select set_config('test.w',public.pms_command('create_workspace','{"name":"Automation"}')->>'workspace_id',true);
select set_config('test.p',public.pms_command('add_property',jsonb_build_object('workspace_id',current_setting('test.w'),'name','Test'))->>'id',true);
select set_config('test.invite',public.pms_command('invite',jsonb_build_object('workspace_id',current_setting('test.w'),'email','auto-cleaner@example.test','name','Cleaner','role','cleaner'))->>'token',true);
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select public.pms_command('accept_invite',jsonb_build_object('token',current_setting('test.invite')));
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select public.pms_command('configure_rule',jsonb_build_object('workspace_id',current_setting('test.w'),'property_id',current_setting('test.p'),'cleaner_id','22222222-2222-4222-8222-222222222222'));
select set_config('test.f',public.pms_save_feed(jsonb_build_object('workspace_id',current_setting('test.w'),'property_id',current_setting('test.p'),'channel','airbnb','ciphertext','abcdefghijklmnop.abcdefghijklmnopqrstuv.abcdefghijklmnopqrstuvwxyz','events',jsonb_build_array(jsonb_build_object('uid','feed-1','checkin',current_date+2,'checkout',current_date+3))))->>'id',true);
select pg_temp.assert_true((select count(*)=1 from public.pms_tasks where status='assigned'),'automatic assignment');
select pg_temp.assert_true((select count(*)=1 from public.pms_calendar_connections),'owner connection metadata');
select pg_temp.assert_true(pg_temp.denied('select * from connect_private.calendar_secrets'),'owner cannot read ciphertext');
select pg_temp.assert_true(pg_temp.denied('select public.pms_claim_feeds(3)'),'authenticated cannot claim jobs');
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
select pg_temp.assert_true((select count(*)=0 from public.pms_calendar_connections),'other workspace cannot see connections');
select pg_temp.assert_true(pg_temp.denied(format('select public.pms_command(%L,%L::jsonb)','disable_feed',jsonb_build_object('workspace_id',current_setting('test.w'),'connection_id',current_setting('test.f')))),'other workspace cannot disable feed');
reset role;
update public.pms_calendar_connections set next_sync_at=now()-interval '1 minute' where id=current_setting('test.f')::uuid;
set local role service_role;
select set_config('test.claim',public.pms_claim_feeds(3)::text,true);
select pg_temp.assert_true(jsonb_array_length(current_setting('test.claim')::jsonb)=1,'claim due feed');
select pg_temp.assert_true(jsonb_array_length(public.pms_claim_feeds(3))=0,'lease prevents duplicate claim');
select public.pms_finish_feed(jsonb_build_object('connection_id',current_setting('test.f'),'lease_id',current_setting('test.claim')::jsonb->0->>'lease_id','events',jsonb_build_array(jsonb_build_object('uid','feed-2','checkin',current_date+4,'checkout',current_date+6))));
select pg_temp.assert_true(pg_temp.denied(format('select public.pms_finish_feed(%L::jsonb)',jsonb_build_object('connection_id',current_setting('test.f'),'lease_id',current_setting('test.claim')::jsonb->0->>'lease_id','events','[]'::jsonb))),'lease single use');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select pg_temp.assert_true((select sync_review_required and status='confirmed' from public.pms_reservations where external_id='feed-1'),'missing reservation flagged but not cancelled');
select pg_temp.assert_true((select count(*)=2 from public.pms_tasks where status='assigned'),'second booking auto-assigned');
select public.pms_command('disable_feed',jsonb_build_object('workspace_id',current_setting('test.w'),'connection_id',current_setting('test.f')));
select pg_temp.assert_true((select not enabled and status='disabled' from public.pms_calendar_connections where id=current_setting('test.f')::uuid),'feed disabled');
reset role;
select pg_temp.assert_true((select count(*)=0 from connect_private.calendar_secrets),'disconnect removes ciphertext');
rollback;
