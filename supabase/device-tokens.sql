-- JBLINK Android (FCM) device tokens + web-push subscription expectations.
-- Run ONCE in Supabase Dashboard > SQL Editor, project sanewise
-- (ghgcrsjwpsywqwxfbhvx). Safe to re-run: every statement is idempotent
-- and nothing existing is dropped or rewritten.
--
-- What this gives the send-push Edge Function:
--   * public.jblink_device_tokens - FCM registration tokens saved by the
--     JBLINK Android app (package ng.com.jblinkfooties.app). The app may
--     also subscribe admin devices to the FCM topic 'orders'; tokens in
--     this table are the direct-send fallback and the cleanup list.
--   * public.push_subscriptions - the existing web-push table the
--     website/admin PWA already uses (app='jblink'). Only missing
--     columns/index/policies are added below; existing rows are kept.

-- ============================================================
-- 1) FCM device tokens
-- ============================================================
create table if not exists public.jblink_device_tokens (
  id         uuid primary key default gen_random_uuid(),
  token      text not null unique,
  platform   text not null default 'android'
             check (platform in ('android','ios','web')),
  user_id    uuid references auth.users(id) on delete set null,
  app        text not null default 'jblink',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists jblink_device_tokens_app_platform_idx
  on public.jblink_device_tokens (app, platform);
create index if not exists jblink_device_tokens_user_idx
  on public.jblink_device_tokens (user_id);

create or replace function public.jblink_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists jblink_device_tokens_touch on public.jblink_device_tokens;
create trigger jblink_device_tokens_touch
  before update on public.jblink_device_tokens
  for each row execute function public.jblink_touch_updated_at();

alter table public.jblink_device_tokens enable row level security;

-- The app saves/refreshes its own token. A token row may be anonymous
-- (user_id null, e.g. saved before login) or owned by the signed-in
-- user; nobody may write a row in somebody else's name. Knowing a
-- token is what identifies the device, so there is deliberately NO
-- select policy for anon: tokens cannot be listed from the app.
drop policy if exists "jblink device tokens insert own" on public.jblink_device_tokens;
create policy "jblink device tokens insert own"
  on public.jblink_device_tokens for insert
  to anon, authenticated
  with check (app = 'jblink' and (user_id is null or user_id = auth.uid()));

drop policy if exists "jblink device tokens update own" on public.jblink_device_tokens;
create policy "jblink device tokens update own"
  on public.jblink_device_tokens for update
  to anon, authenticated
  using (user_id is null or user_id = auth.uid())
  with check (app = 'jblink' and (user_id is null or user_id = auth.uid()));

-- Signed-in users may see/remove only their own tokens. Anon gets no
-- select and no delete. The Edge Function uses the service role
-- (full access, bypasses RLS) to send and to delete dead tokens.
drop policy if exists "jblink device tokens select own" on public.jblink_device_tokens;
create policy "jblink device tokens select own"
  on public.jblink_device_tokens for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "jblink device tokens delete own" on public.jblink_device_tokens;
create policy "jblink device tokens delete own"
  on public.jblink_device_tokens for delete
  to authenticated
  using (user_id = auth.uid());

-- ============================================================
-- 2) Web-push subscriptions (existing table - confirm only)
-- The website and the JBLINK Admin PWA upsert rows shaped as:
--   user_id, endpoint (unique), p256dh, auth, app='jblink', user_agent
-- and send-push reads them with the service role. The statements
-- below only fill gaps if the live table is missing a piece.
-- ============================================================
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  app        text,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.push_subscriptions
  add column if not exists app text;
alter table public.push_subscriptions
  add column if not exists user_agent text;
alter table public.push_subscriptions
  add column if not exists created_at timestamptz not null default now();
alter table public.push_subscriptions
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists push_subscriptions_endpoint_uidx
  on public.push_subscriptions (endpoint);
create index if not exists push_subscriptions_user_app_idx
  on public.push_subscriptions (user_id, app);

drop trigger if exists push_subscriptions_touch on public.push_subscriptions;
create trigger push_subscriptions_touch
  before update on public.push_subscriptions
  for each row execute function public.jblink_touch_updated_at();

alter table public.push_subscriptions enable row level security;

-- Each signed-in user manages only their own subscriptions (the admin
-- PWA also deletes its own replaced endpoint). No anon access. The
-- service role reads all rows to send pushes and deletes dead ones.
drop policy if exists "push subscriptions insert own" on public.push_subscriptions;
create policy "push subscriptions insert own"
  on public.push_subscriptions for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "push subscriptions update own" on public.push_subscriptions;
create policy "push subscriptions update own"
  on public.push_subscriptions for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "push subscriptions select own" on public.push_subscriptions;
create policy "push subscriptions select own"
  on public.push_subscriptions for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "push subscriptions delete own" on public.push_subscriptions;
create policy "push subscriptions delete own"
  on public.push_subscriptions for delete
  to authenticated
  using (user_id = auth.uid());

notify pgrst, 'reload schema';

-- Check (counts only, no token/endpoint values):
select 'jblink_device_tokens' as table_name, count(*) as rows
  from public.jblink_device_tokens
union all
select 'push_subscriptions (app=jblink)', count(*)
  from public.push_subscriptions where app = 'jblink';
