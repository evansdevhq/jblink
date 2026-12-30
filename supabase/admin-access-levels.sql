-- JBLINK separate admin access levels + shop settings.
-- Run ONCE in Supabase Dashboard > SQL Editor, project sanewise
-- (ghgcrsjwpsywqwxfbhvx). Safe to re-run.
-- Owner = Joshua (full control). Manager = products/orders/customers.
-- Staff = orders only. Customers have NO admin access.
-- Nobody creates an admin publicly: person registers + verifies email,
-- then Owner grants Manager/Staff inside Admin > Admins.

alter table public.jblink_profiles
  drop constraint if exists jblink_profiles_role_check;
alter table public.jblink_profiles
  add constraint jblink_profiles_role_check
  check (role in ('customer','owner','manager','staff'));

create or replace function public.jblink_role()
returns text language sql stable security definer set search_path=public as $$
  select p.role from public.jblink_profiles p
  where p.id=auth.uid() and p.is_admin=true
    and p.role in ('owner','manager','staff');
$$;
create or replace function public.jblink_is_owner()
returns boolean language sql stable security definer set search_path=public as $$
  select public.jblink_role()='owner';
$$;
create or replace function public.jblink_is_admin()
returns boolean language sql stable security definer set search_path=public as $$
  select public.jblink_role() is not null;
$$;
create or replace function public.jblink_can_products()
returns boolean language sql stable security definer set search_path=public as $$
  select public.jblink_role() in ('owner','manager');
$$;

-- Role changes: Owner only (or dashboard/service). No self-promotion.
create or replace function public.jblink_protect_role()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if current_user not in ('postgres','service_role','supabase_admin')
     and not public.jblink_is_owner()
     and (new.role is distinct from old.role
          or new.is_admin is distinct from old.is_admin) then
    raise exception 'Only the JBLINK Owner can change team access';
  end if;
  return new;
end $$;
drop trigger if exists jblink_protect_role_trg on public.jblink_profiles;
create trigger jblink_protect_role_trg before update on public.jblink_profiles
  for each row execute function public.jblink_protect_role();

-- Products/prices/photos: Owner + Manager only (Staff blocked server-side)
drop policy if exists "admin write products" on public.jblink_products;
create policy "admin write products" on public.jblink_products
  for all using (public.jblink_can_products())
  with check (public.jblink_can_products());

-- Orders: Owner + Manager + Staff may read/update status
drop policy if exists "admin read orders" on public.jblink_orders;
create policy "admin read orders" on public.jblink_orders
  for select using (public.jblink_is_admin());
drop policy if exists "admin update orders" on public.jblink_orders;
create policy "admin update orders" on public.jblink_orders
  for update using (public.jblink_is_admin())
  with check (public.jblink_is_admin());

-- Reviews/complaints: Owner + Manager
drop policy if exists "admin manage reviews" on public.jblink_reviews;
create policy "admin manage reviews" on public.jblink_reviews
  for all using (public.jblink_can_products())
  with check (public.jblink_can_products());
drop policy if exists "admin manage complaints" on public.jblink_complaints;
create policy "admin manage complaints" on public.jblink_complaints
  for all using (public.jblink_can_products())
  with check (public.jblink_can_products());

-- Profiles: Owner manages team access; customers own profile only
drop policy if exists "admin update profiles" on public.jblink_profiles;
create policy "admin update profiles" on public.jblink_profiles
  for update using (public.jblink_is_owner())
  with check (public.jblink_is_owner());

-- Admin requests: Owner only
alter table public.jblink_admin_requests
  drop constraint if exists jblink_admin_requests_requested_role_check;
alter table public.jblink_admin_requests
  add constraint jblink_admin_requests_requested_role_check
  check (requested_role in ('manager','staff'));
drop policy if exists "admins only admin requests" on public.jblink_admin_requests;
create policy "admins only admin requests" on public.jblink_admin_requests
  for all using (public.jblink_is_owner())
  with check (public.jblink_is_owner());

-- Shop settings (banner/headline/WhatsApp/delivery/open-closed):
-- everyone may READ, only Owner may WRITE.
create table if not exists public.jblink_settings (
  id text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.jblink_settings enable row level security;
drop policy if exists "public read jblink settings" on public.jblink_settings;
create policy "public read jblink settings" on public.jblink_settings
  for select using (true);
drop policy if exists "owner write jblink settings" on public.jblink_settings;
create policy "owner write jblink settings" on public.jblink_settings
  for all using (public.jblink_is_owner())
  with check (public.jblink_is_owner());
insert into public.jblink_settings (id,value) values ('shop','{}'::jsonb)
on conflict (id) do nothing;

-- Product photo uploads: Owner + Manager
drop policy if exists "admin upload jblink images" on storage.objects;
create policy "admin upload jblink images" on storage.objects
  for insert with check (bucket_id='jblink-product-images' and public.jblink_can_products());
drop policy if exists "admin update jblink images" on storage.objects;
create policy "admin update jblink images" on storage.objects
  for update using (bucket_id='jblink-product-images' and public.jblink_can_products())
  with check (bucket_id='jblink-product-images' and public.jblink_can_products());
drop policy if exists "admin delete jblink images" on storage.objects;
create policy "admin delete jblink images" on storage.objects
  for delete using (bucket_id='jblink-product-images' and public.jblink_can_products());

notify pgrst, 'reload schema';
select email, role, is_admin from public.jblink_profiles
where role in ('owner','manager','staff') order by role;
