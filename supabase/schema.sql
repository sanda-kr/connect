-- Connect 민박 매니저 — 전체 스키마
-- Supabase 대시보드 > SQL Editor에서 이 파일 전체를 붙여넣고 실행하세요.

-- ============================================================
-- 1. 프로필 (가입자 정보 + 역할)
--    첫 가입자는 owner(사장님), 이후 가입자는 staff(직원)
-- ============================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text,
  role text not null default 'staff' check (role in ('owner', 'staff')),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    -- 첫 가입자만 owner
    case when exists (select 1 from public.profiles) then 'staff' else 'owner' end
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- profiles RLS에서 재귀 없이 역할을 확인하기 위한 헬퍼
create or replace function public.is_owner()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'owner'
  );
$$;

-- ============================================================
-- 2. 숙소
-- ============================================================
create table if not exists public.properties (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  memo text,
  created_at timestamptz not null default now()
);

-- ============================================================
-- 3. 플랫폼별 iCal 피드 (숙소당 플랫폼별 1개씩 등록)
-- ============================================================
create table if not exists public.ical_feeds (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  platform text not null check (platform in ('airbnb', 'booking', 'trip', 'm33', 'liveanywhere', 'other')),
  url text not null,
  last_synced_at timestamptz,
  created_at timestamptz not null default now()
);

-- ============================================================
-- 4. 예약 (iCal 동기화로 채워짐)
-- ============================================================
create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  feed_id uuid not null references public.ical_feeds(id) on delete cascade,
  platform text not null,
  uid text not null,
  summary text,
  checkin date not null,
  checkout date not null,
  guest_name text,
  guest_email text,
  guest_access_token text unique,
  guest_accessed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (feed_id, uid)
);

alter table if exists public.reservations add column if not exists guest_name text;
alter table if exists public.reservations add column if not exists guest_email text;
alter table if exists public.reservations add column if not exists guest_access_token text;
alter table if exists public.reservations add column if not exists guest_accessed_at timestamptz;

create or replace function public.ensure_reservation_guest_token()
returns trigger
language plpgsql
as $$
begin
  if new.guest_access_token is null then
    new.guest_access_token := substring(md5(random()::text || clock_timestamp()::text), 1, 32);
  end if;
  return new;
end;
$$;

drop trigger if exists reservation_guest_token_trigger on public.reservations;
create trigger reservation_guest_token_trigger
  before insert on public.reservations
  for each row execute function public.ensure_reservation_guest_token();

create index if not exists idx_reservations_guest_token on public.reservations(guest_access_token);

-- ============================================================
-- 5. 청소 태스크 (체크아웃 날짜마다 자동 생성)
--    예약이 취소되어 삭제돼도 완료된 청소 기록은 남긴다 (set null)
-- ============================================================
create table if not exists public.cleaning_tasks (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  reservation_id uuid references public.reservations(id) on delete set null,
  due_date date not null,
  status text not null default 'pending' check (status in ('pending', 'done')),
  note text,
  completed_at timestamptz,
  completed_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (reservation_id)
);

-- ============================================================
-- 6. 청소 보고 사진
-- ============================================================
create table if not exists public.cleaning_photos (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.cleaning_tasks(id) on delete cascade,
  storage_path text not null,
  uploaded_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- ============================================================
-- 6-1. 청소 배정 (우선순위 클리너에게 순차 요청)
--      1순위가 거절하거나 제한 시간 내 무응답이면 다음 순위로 넘어가고,
--      전원이 응답하지 않으면 미배정으로 남겨 사장님이 직접 배정한다.
-- ============================================================
alter table if exists public.profiles
  add column if not exists cleaner_priority int;

-- 응답 대기 시간(시간 단위). 사장님이 조정한다.
alter table if exists public.properties
  add column if not exists offer_timeout_hours int not null default 3;

alter table if exists public.cleaning_tasks
  add column if not exists assigned_to uuid references public.profiles(id);
alter table if exists public.cleaning_tasks
  add column if not exists assignment_state text not null default 'unassigned'
    check (assignment_state in ('unassigned', 'offering', 'assigned'));

create table if not exists public.cleaning_offers (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.cleaning_tasks(id) on delete cascade,
  cleaner_id uuid not null references public.profiles(id) on delete cascade,
  priority int not null,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'expired')),
  sent_at timestamptz not null default now(),
  expires_at timestamptz not null,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  -- 같은 태스크를 같은 사람에게 두 번 제안하지 않는다
  unique (task_id, cleaner_id)
);

create index if not exists idx_cleaning_offers_task on public.cleaning_offers(task_id);
create index if not exists idx_cleaning_offers_cleaner
  on public.cleaning_offers(cleaner_id, status);
create index if not exists idx_cleaning_offers_expiry
  on public.cleaning_offers(status, expires_at);

-- ============================================================
-- 7. RLS (내부 소규모 팀용: 조회는 전원, 관리는 owner)
-- ============================================================
alter table public.profiles enable row level security;
alter table public.properties enable row level security;
alter table public.ical_feeds enable row level security;
alter table public.reservations enable row level security;
alter table public.cleaning_tasks enable row level security;
alter table public.cleaning_photos enable row level security;

-- profiles: 본인 것 조회, owner는 전체 조회
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_owner());

-- properties: 조회는 전원, 쓰기는 owner만
drop policy if exists "properties_select" on public.properties;
create policy "properties_select" on public.properties
  for select to authenticated using (true);
drop policy if exists "properties_write" on public.properties;
create policy "properties_write" on public.properties
  for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- ical_feeds: 조회는 전원, 등록/삭제는 owner만.
-- update는 전원 허용 (직원이 동기화 버튼을 눌러도 last_synced_at 갱신이 되도록)
drop policy if exists "ical_feeds_select" on public.ical_feeds;
create policy "ical_feeds_select" on public.ical_feeds
  for select to authenticated using (true);
drop policy if exists "ical_feeds_insert" on public.ical_feeds;
create policy "ical_feeds_insert" on public.ical_feeds
  for insert to authenticated with check (public.is_owner());
drop policy if exists "ical_feeds_update" on public.ical_feeds;
create policy "ical_feeds_update" on public.ical_feeds
  for update to authenticated using (true) with check (true);
drop policy if exists "ical_feeds_delete" on public.ical_feeds;
create policy "ical_feeds_delete" on public.ical_feeds
  for delete to authenticated using (public.is_owner());

-- 예약/청소/사진: 직원도 동기화·완료 처리를 해야 하므로 전원 읽기/쓰기
drop policy if exists "reservations_all" on public.reservations;
create policy "reservations_all" on public.reservations
  for all to authenticated using (true) with check (true);
drop policy if exists "cleaning_tasks_all" on public.cleaning_tasks;
create policy "cleaning_tasks_all" on public.cleaning_tasks
  for all to authenticated using (true) with check (true);
drop policy if exists "cleaning_photos_all" on public.cleaning_photos;
create policy "cleaning_photos_all" on public.cleaning_photos
  for all to authenticated using (true) with check (true);

-- ============================================================
-- 8. 청소 사진 스토리지 버킷 (비공개, 로그인 사용자만 접근)
-- ============================================================
insert into storage.buckets (id, name, public)
values ('cleaning-photos', 'cleaning-photos', false)
on conflict (id) do nothing;

drop policy if exists "cleaning_photos_upload" on storage.objects;
create policy "cleaning_photos_upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'cleaning-photos');
drop policy if exists "cleaning_photos_read" on storage.objects;
create policy "cleaning_photos_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'cleaning-photos');
drop policy if exists "cleaning_photos_remove" on storage.objects;
create policy "cleaning_photos_remove" on storage.objects
  for delete to authenticated
  using (bucket_id = 'cleaning-photos');

-- ============================================================
-- 9. 메시지 (각 플랫폼의 채팅/문의 + 게스트-호스트 직접 메시지)
--    source: 'airbnb', 'booking', 'm33', 'direct' (직접 문의/채팅)
--    sent_by: 'guest', 'host', 'system' (플랫폼 메시지는 system)
-- ============================================================
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  reservation_id uuid references public.reservations(id) on delete cascade,
  source text not null default 'direct',
  sent_by text not null check (sent_by in ('guest', 'host', 'system')),
  sent_by_id uuid references public.profiles(id) on delete set null,
  external_id text,
  guest_name text,
  guest_email text,
  guest_contact text,
  subject text,
  body text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  external_created_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists idx_messages_property on public.messages(property_id);
create index if not exists idx_messages_reservation on public.messages(reservation_id);
create index if not exists idx_messages_created on public.messages(created_at);

alter table public.messages enable row level security;
drop policy if exists "messages_all" on public.messages;
create policy "messages_all" on public.messages
  for all to authenticated using (true) with check (true);

-- ============================================================
-- 10. 플랫폼 연동 정보 (API 키/인증 저장)
--     각 숙소마다 각 플랫폼의 인증 정보 관리
-- ============================================================
create table if not exists public.platform_integrations (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  platform text not null,
  auth_data jsonb,
  last_synced_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (property_id, platform)
);

alter table public.platform_integrations enable row level security;
drop policy if exists "platform_integrations_all" on public.platform_integrations;
create policy "platform_integrations_all" on public.platform_integrations
  for all to authenticated using (true) with check (public.is_owner());
