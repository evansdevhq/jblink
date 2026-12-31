-- ============================================================
-- JBLINK TRACKING FIX — RUN ONCE (safe to re-run)
-- Supabase Dashboard > SQL Editor > project ghgcrsjwpsywqwxfbhvx
-- Paste this WHOLE file, press Run. No secrets in this file.
--
-- Why customers complained "No online record found" (31 Dec 2026):
-- 1. The guest tracking function jblink_track_order was never
--    installed (live check: RPC returns 404 PGRST202).
-- 2. Anonymous customers cannot SELECT jblink_orders (RLS is
--    admin-only), so direct lookup always returned empty.
-- This file installs the safe ref+phone tracking function and
-- makes sure guest checkout inserts are allowed.
-- ============================================================

-- Columns the order flow needs (no-op if already there)
alter table public.jblink_orders add column if not exists order_ref text;
alter table public.jblink_orders add column if not exists customer_name text;
alter table public.jblink_orders add column if not exists customer_phone text;
alter table public.jblink_orders add column if not exists customer_email text;
alter table public.jblink_orders add column if not exists delivery_address text;
alter table public.jblink_orders add column if not exists total_text text;
alter table public.jblink_orders add column if not exists details text;
alter table public.jblink_orders add column if not exists pickup_junction text;
alter table public.jblink_orders add column if not exists tracking_history jsonb not null default '[]'::jsonb;
alter table public.jblink_orders add column if not exists updated_at timestamptz;

-- Guest/customer checkout insert (admins still read/update via admin policies)
alter table public.jblink_orders enable row level security;
grant insert on public.jblink_orders to anon, authenticated;
drop policy if exists "checkout insert orders" on public.jblink_orders;
create policy "checkout insert orders" on public.jblink_orders
  for insert to anon, authenticated
  with check (true);

-- Backfill phone from details for old minimal-fallback rows
-- (details text contains "Phone: 0803..." from app/website orders)
update public.jblink_orders
set customer_phone = substring(details from 'Phone:\s*([+0-9][0-9 ]{8,})')
where (customer_phone is null or trim(customer_phone) = '')
  and details ~ 'Phone:\s*[+0-9]';

-- Safe guest tracking: returns only public-safe fields, and only
-- when BOTH the order reference and the ordering phone match.
create or replace function public.jblink_track_order(p_order_ref text, p_phone text)
returns table(order_ref text,status text,total_text text,created_at timestamptz,
              updated_at timestamptz,tracking_history jsonb,pickup_junction text)
language sql stable security definer set search_path=public as $$
 select o.order_ref,o.status,o.total_text,o.created_at,o.updated_at,
        o.tracking_history,o.pickup_junction
 from public.jblink_orders o
 where upper(trim(o.order_ref)) = upper(trim(p_order_ref))
 and right(regexp_replace(coalesce(o.customer_phone,''),'\D','','g'),10)
   = right(regexp_replace(coalesce(p_phone,''),'\D','','g'),10)
 and length(regexp_replace(coalesce(p_phone,''),'\D','','g')) >= 10
 limit 1;
$$;
revoke all on function public.jblink_track_order(text,text) from public;
grant execute on function public.jblink_track_order(text,text) to anon, authenticated;

notify pgrst, 'reload schema';

-- Verify: should return one row naming the function.
select proname from pg_proc
where pronamespace = 'public'::regnamespace and proname = 'jblink_track_order';
