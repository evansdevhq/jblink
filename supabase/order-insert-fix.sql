-- URGENT JBLINK order insert fix (20 Dec 2026)
-- Run in Supabase Dashboard > SQL Editor, project sanewise
-- (ghgcrsjwpsywqwxfbhvx). Safe to re-run.
--
-- Diagnosis (verified live with the publishable key):
-- 1. The frontend sent product_id/size, but the live jblink_orders table
--    has no such columns -> PGRST204, every order failed. Frontend fixed
--    separately (jblink-v9) to send only real columns.
-- 2. Anonymous checkout insert is blocked by RLS (42501): the
--    "checkout insert orders" policy is missing on the live table.
--    This file adds it so guests and customers can place orders.
--    Admins still read/update via jblink_is_admin() policies.

alter table public.jblink_orders enable row level security;

grant insert on public.jblink_orders to anon, authenticated;

drop policy if exists "checkout insert orders" on public.jblink_orders;
create policy "checkout insert orders" on public.jblink_orders
  for insert to anon, authenticated
  with check (true);

-- Make sure the rich order columns exist (no-op if already there).
alter table public.jblink_orders add column if not exists order_ref text;
alter table public.jblink_orders add column if not exists customer_name text;
alter table public.jblink_orders add column if not exists customer_phone text;
alter table public.jblink_orders add column if not exists delivery_address text;
alter table public.jblink_orders add column if not exists total_text text;
alter table public.jblink_orders add column if not exists details text;

notify pgrst, 'reload schema';

-- Verify: should list the checkout insert policy.
select policyname, cmd, roles
from pg_policies
where schemaname = 'public' and tablename = 'jblink_orders'
order by policyname;
