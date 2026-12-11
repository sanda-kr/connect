-- Additive Roompio shared-pilot expansion. No commerce/Auth config changes.
begin;
create table roompio.rate_plans(
 workspace_id uuid not null, property_id uuid not null, day date not null,
 price_krw integer not null check(price_krw between 0 and 10000000),
 min_nights integer not null default 1 check(min_nights between 1 and 90),
 planned_closed boolean not null default false,
 primary key(workspace_id,property_id,day),
 foreign key(workspace_id,property_id) references roompio.pms_properties(workspace_id,id)
);
create table roompio.cash_entries(
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
 property_id uuid not null, reservation_id uuid, occurred_on date not null,
 direction text not null check(direction in ('income','expense')),
 category text not null check(category in ('accommodation','cleaning','supplies','maintenance','utilities','refund','other')),
 amount_krw bigint not null check(amount_krw between 1 and 1000000000),
 memo text not null default '' check(length(memo)<=240),
 request_id uuid not null, voided_at timestamptz, created_at timestamptz not null default now(),
 unique(workspace_id,request_id),
 foreign key(workspace_id,property_id) references roompio.pms_properties(workspace_id,id)
);
create table roompio.message_templates(
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references roompio.pms_workspaces(id),
 title text not null check(length(trim(title)) between 1 and 60),
 stage text not null check(stage in ('booking','pre_checkin','checkin','checkout','review','other')),
 body text not null check(length(trim(body)) between 1 and 2000), created_at timestamptz not null default now()
);
create table roompio.review_log(
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,property_id uuid not null,
 channel text not null check(channel in ('airbnb','booking','trip','agoda','manual','other')),
 reviewed_on date not null,rating integer not null check(rating between 1 and 5),
 summary text not null check(length(trim(summary)) between 1 and 500),
 reply_draft text not null default '' check(length(reply_draft)<=1000),
 archived_at timestamptz,created_at timestamptz not null default now(),
 foreign key(workspace_id,property_id) references roompio.pms_properties(workspace_id,id)
);
create index roompio_cash_month on roompio.cash_entries(workspace_id,occurred_on);
create index roompio_template_workspace on roompio.message_templates(workspace_id);
create index roompio_review_workspace on roompio.review_log(workspace_id,reviewed_on);
do $$ declare n text; begin
 foreach n in array array['rate_plans','cash_entries','message_templates','review_log'] loop
 execute format('alter table roompio.%I enable row level security',n);
 execute format('revoke all on roompio.%I from public,anon,authenticated,service_role',n);
 execute format('grant select on roompio.%I to authenticated',n);
 end loop;
end $$;
create policy roompio_rate_read on roompio.rate_plans for select to authenticated using(roompio_private.has_role(workspace_id,array['owner','manager']));
create policy roompio_cash_read on roompio.cash_entries for select to authenticated using(roompio_private.has_role(workspace_id,array['owner','accountant']));
create policy roompio_template_read on roompio.message_templates for select to authenticated using(roompio_private.has_role(workspace_id,array['owner','manager']));
create policy roompio_review_read on roompio.review_log for select to authenticated using(roompio_private.has_role(workspace_id,array['owner','manager']));
create view public.roompio_rates with (security_invoker=true) as select * from roompio.rate_plans;
create view public.roompio_cash with (security_invoker=true) as select * from roompio.cash_entries;
create view public.roompio_templates with (security_invoker=true) as select * from roompio.message_templates;
create view public.roompio_reviews with (security_invoker=true) as select * from roompio.review_log;
revoke all on public.roompio_rates,public.roompio_cash,public.roompio_templates,public.roompio_reviews from public,anon,authenticated,service_role;
grant select on public.roompio_rates,public.roompio_cash,public.roompio_templates,public.roompio_reviews to authenticated;
create function roompio_private.ops(a text,v jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();w uuid:=(v->>'workspace_id')::uuid;p uuid; rid uuid; target uuid; d1 date;d2 date;
 role_name text; price int; minimum int; closed boolean; amount bigint; direction text; cat text; req_id uuid; txt text; title_text text; stage_text text; stars int; ch text; affected int;
begin
 if u is null or v is null or jsonb_typeof(v)<>'object' or length(v::text)>12000 or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then raise exception 'not authorized' using errcode='42501';end if;
 select role into role_name from roompio.pms_memberships where workspace_id=w and user_id=u and active for update;
 if role_name is null then raise exception 'not authorized' using errcode='42501';end if;
 if a in ('cash_add','cash_void') then
  if role_name not in ('owner','accountant') then raise exception 'not authorized' using errcode='42501';end if;
 elsif a in ('rate_set','rate_clear','template_save','template_delete','review_save','review_archive') then
  if role_name not in ('owner','manager') then raise exception 'not authorized' using errcode='42501';end if;
 else raise exception 'unsupported operation';
 end if;
 -- Serialize pilot quotas and idempotent writes in each workspace.
 perform 1 from roompio.pms_workspaces where id=w for update;
 if a in ('rate_set','rate_clear','cash_add','review_save') then
  p:=(v->>'property_id')::uuid;
  if not exists(select 1 from roompio.pms_properties where workspace_id=w and id=p) then raise exception 'not authorized' using errcode='42501';end if;
 end if;
 if a in ('rate_set','rate_clear') then
  d1:=(v->>'start')::date;d2:=(v->>'end')::date;
  if d1 is null or d2 is null or d2<d1 or d2-d1>89 or d1<current_date-366 or d2>current_date+730 then raise exception 'invalid dates';end if;
  if a='rate_set' then
   price:=(v->>'price_krw')::int;minimum:=(v->>'min_nights')::int;closed:=coalesce((v->>'planned_closed')::boolean,false);
   if price is null or price not between 0 and 10000000 or minimum is null or minimum not between 1 and 90 then raise exception 'invalid rate';end if;
   if (select count(*) from roompio.rate_plans where workspace_id=w)+(d2-d1+1)-(select count(*) from roompio.rate_plans where workspace_id=w and property_id=p and day between d1 and d2)>2000 then raise exception 'pilot quota';end if;
   insert into roompio.rate_plans(workspace_id,property_id,day,price_krw,min_nights,planned_closed)
   select w,p,d1+g,price,minimum,closed from generate_series(0,d2-d1) g
   on conflict(workspace_id,property_id,day) do update set price_krw=excluded.price_krw,min_nights=excluded.min_nights,planned_closed=excluded.planned_closed;
  else delete from roompio.rate_plans where workspace_id=w and property_id=p and day between d1 and d2;
  end if;
  target:=p;
 elsif a='cash_add' then
  d1:=(v->>'occurred_on')::date;amount:=(v->>'amount_krw')::bigint;direction:=v->>'direction';cat:=v->>'category';txt:=coalesce(trim(v->>'memo'),'');rid:=nullif(v->>'reservation_id','')::uuid;req_id:=(v->>'request_id')::uuid;
  if d1 is null or d1<current_date-730 or d1>current_date or amount is null or amount not between 1 and 1000000000 or direction is null or direction not in ('income','expense') or cat is null or cat not in ('accommodation','cleaning','supplies','maintenance','utilities','refund','other') or length(txt)>240 or req_id is null or (v->>'ack') is distinct from 'external-record-only' then raise exception 'invalid cash record';end if;
  if rid is not null and not exists(select 1 from roompio.pms_reservations where workspace_id=w and property_id=p and id=rid) then raise exception 'not authorized' using errcode='42501';end if;
  select id into target from roompio.cash_entries c where c.workspace_id=w and c.request_id=req_id;
  if found then return jsonb_build_object('id',target,'duplicate',true);end if;
  if (select count(*) from roompio.cash_entries where workspace_id=w)>=1000 then raise exception 'pilot quota';end if;
  insert into roompio.cash_entries(workspace_id,property_id,reservation_id,occurred_on,direction,category,amount_krw,memo,request_id) values(w,p,rid,d1,direction,cat,amount,txt,req_id) returning id into target;
 elsif a='cash_void' then
  target:=(v->>'id')::uuid;
  update roompio.cash_entries set voided_at=now() where workspace_id=w and id=target and voided_at is null;
  if not found then raise exception 'not authorized' using errcode='42501';end if;
 elsif a='template_save' then
  target:=nullif(v->>'id','')::uuid;title_text:=trim(v->>'title');stage_text:=v->>'stage';txt:=trim(v->>'body');
  if title_text is null or length(title_text) not between 1 and 60 or stage_text is null or stage_text not in ('booking','pre_checkin','checkin','checkout','review','other') or txt is null or length(txt) not between 1 and 2000 then raise exception 'invalid template';end if;
  if target is null then
   if (select count(*) from roompio.message_templates where workspace_id=w)>=40 then raise exception 'pilot quota';end if;
   insert into roompio.message_templates(workspace_id,title,stage,body) values(w,title_text,stage_text,txt) returning id into target;
  else
   update roompio.message_templates set title=title_text,stage=stage_text,body=txt where workspace_id=w and id=target;
   if not found then raise exception 'not authorized' using errcode='42501';end if;
  end if;
 elsif a='template_delete' then
  target:=(v->>'id')::uuid;
  delete from roompio.message_templates where workspace_id=w and id=target;
  if not found then raise exception 'not authorized' using errcode='42501';end if;
 elsif a='review_save' then
  target:=nullif(v->>'id','')::uuid;d1:=(v->>'reviewed_on')::date;stars:=(v->>'rating')::int;txt:=trim(v->>'summary');ch:=v->>'channel';
  if d1 is null or d1<current_date-730 or d1>current_date or stars is null or stars not between 1 and 5 or txt is null or length(txt) not between 1 and 500 or ch is null or ch not in ('airbnb','booking','trip','agoda','manual','other') or length(coalesce(v->>'reply_draft',''))>1000 then raise exception 'invalid review';end if;
  if target is null then
   if (select count(*) from roompio.review_log where workspace_id=w)>=200 then raise exception 'pilot quota';end if;
   insert into roompio.review_log(workspace_id,property_id,channel,reviewed_on,rating,summary,reply_draft) values(w,p,ch,d1,stars,txt,coalesce(v->>'reply_draft','')) returning id into target;
  else
   update roompio.review_log set property_id=p,channel=ch,reviewed_on=d1,rating=stars,summary=txt,reply_draft=coalesce(v->>'reply_draft','') where workspace_id=w and id=target and archived_at is null;
   if not found then raise exception 'not authorized' using errcode='42501';end if;
  end if;
 else
  target:=(v->>'id')::uuid;
  update roompio.review_log set archived_at=now() where workspace_id=w and id=target and archived_at is null;
  if not found then raise exception 'not authorized' using errcode='42501';end if;
 end if;
 insert into roompio.pms_audit(workspace_id,actor_id,action,entity_id) values(w,u,'ops_'||a,target);
 return jsonb_build_object('id',target);
end $$;
revoke all on function roompio_private.ops(text,jsonb) from public,anon,service_role;
grant execute on function roompio_private.ops(text,jsonb) to authenticated;
create function public.roompio_ops_command(action text,payload jsonb) returns jsonb language sql security invoker set search_path='' as $$ select roompio_private.ops(action,payload) $$;
revoke all on function public.roompio_ops_command(text,jsonb) from public,anon,service_role;
grant execute on function public.roompio_ops_command(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
