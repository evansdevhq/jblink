-- JBLINK admin roles: Joshua = owner, Evans = manager.
-- Run in Supabase Dashboard > SQL Editor for project ghgcrsjwpsywqwxfbhvx
-- AFTER Joshua and Evans have each registered on JBLINK with their own
-- email/password and verified their email. Safe to re-run.
-- No shared password: each admin signs in with their own account.

alter table public.jblink_profiles
  add column if not exists role text not null default 'customer';
alter table public.jblink_profiles
  drop constraint if exists jblink_profiles_role_check;
alter table public.jblink_profiles
  add constraint jblink_profiles_role_check
  check (role in ('customer','owner','manager'));

-- Create/grant the two admin profiles from existing auth users.
insert into public.jblink_profiles (id, full_name, role, is_admin)
select id, 'Joshua Augustine', 'owner', true from auth.users
 where lower(email) = 'cobblerjblink1@gmail.com'
on conflict (id) do update set role='owner', is_admin=true,
  full_name=coalesce(public.jblink_profiles.full_name,'Joshua Augustine');

insert into public.jblink_profiles (id, full_name, role, is_admin)
select id, 'Solomon Azubuike', 'manager', true from auth.users
 where lower(email) = 'swissgunners@gmail.com'
on conflict (id) do update set role='manager', is_admin=true,
  full_name=coalesce(public.jblink_profiles.full_name,'Solomon Azubuike');

-- Anyone else is a customer.
update public.jblink_profiles p set role='customer', is_admin=false
 where not exists (select 1 from auth.users u where u.id=p.id
   and lower(u.email) in ('cobblerjblink1@gmail.com','swissgunners@gmail.com'));

-- Server-side authority used by RLS (email must match the role).
create or replace function public.jblink_is_admin()
returns boolean language sql stable security definer set search_path=public as $$
  select exists (
    select 1 from public.jblink_profiles p join auth.users u on u.id=p.id
    where p.id=auth.uid() and (
      (lower(u.email)='cobblerjblink1@gmail.com' and p.role='owner') or
      (lower(u.email)='swissgunners@gmail.com' and p.role='manager')));
$$;

-- Stop users promoting themselves via the API.
create or replace function public.jblink_protect_role()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if current_user not in ('postgres','service_role','supabase_admin')
     and (new.role is distinct from old.role or new.is_admin is distinct from old.is_admin) then
    raise exception 'Admin role can only be granted in the Supabase dashboard';
  end if;
  return new;
end $$;
drop trigger if exists jblink_protect_role_trg on public.jblink_profiles;
create trigger jblink_protect_role_trg before update on public.jblink_profiles
  for each row execute function public.jblink_protect_role();

alter table public.jblink_profiles enable row level security;
alter table public.jblink_products enable row level security;
alter table public.jblink_orders enable row level security;
alter table public.jblink_reviews enable row level security;
alter table public.jblink_complaints enable row level security;

drop policy if exists "own profile" on public.jblink_profiles;
drop policy if exists "own profile read" on public.jblink_profiles;
drop policy if exists "own profile insert" on public.jblink_profiles;
drop policy if exists "own profile update" on public.jblink_profiles;
create policy "own profile read" on public.jblink_profiles
  for select using (auth.uid()=id or public.jblink_is_admin());
create policy "own profile insert" on public.jblink_profiles
  for insert with check (auth.uid()=id and role='customer' and coalesce(is_admin,false)=false);
create policy "own profile update" on public.jblink_profiles
  for update using (auth.uid()=id) with check (auth.uid()=id);

drop policy if exists "admin write products" on public.jblink_products;
create policy "admin write products" on public.jblink_products
  for all using (public.jblink_is_admin()) with check (public.jblink_is_admin());

drop policy if exists "admin manage reviews" on public.jblink_reviews;
create policy "admin manage reviews" on public.jblink_reviews
  for all using (public.jblink_is_admin()) with check (public.jblink_is_admin());

drop policy if exists "admin manage complaints" on public.jblink_complaints;
create policy "admin manage complaints" on public.jblink_complaints
  for all using (public.jblink_is_admin()) with check (public.jblink_is_admin());

drop policy if exists "admin read orders" on public.jblink_orders;
create policy "admin read orders" on public.jblink_orders
  for select using (public.jblink_is_admin());
drop policy if exists "admin update orders" on public.jblink_orders;
create policy "admin update orders" on public.jblink_orders
  for update using (public.jblink_is_admin()) with check (public.jblink_is_admin());

-- Photo uploads for new/edited footwear.
insert into storage.buckets (id,name,public)
values ('jblink-product-images','jblink-product-images',true)
on conflict (id) do update set public=true;

drop policy if exists "public read jblink images" on storage.objects;
create policy "public read jblink images" on storage.objects
  for select using (bucket_id='jblink-product-images');
drop policy if exists "admin upload jblink images" on storage.objects;
create policy "admin upload jblink images" on storage.objects
  for insert with check (bucket_id='jblink-product-images' and public.jblink_is_admin());
drop policy if exists "admin update jblink images" on storage.objects;
create policy "admin update jblink images" on storage.objects
  for update using (bucket_id='jblink-product-images' and public.jblink_is_admin())
  with check (bucket_id='jblink-product-images' and public.jblink_is_admin());
drop policy if exists "admin delete jblink images" on storage.objects;
create policy "admin delete jblink images" on storage.objects
  for delete using (bucket_id='jblink-product-images' and public.jblink_is_admin());

-- Verify (should show owner + manager once both have registered):
select u.email, p.role, p.is_admin
from public.jblink_profiles p join auth.users u on u.id=p.id
where p.role in ('owner','manager') order by p.role;

-- Rich cart orders (WhatsApp/email checkout details for admin print).
alter table public.jblink_orders add column if not exists order_ref text;
alter table public.jblink_orders add column if not exists customer_name text;
alter table public.jblink_orders add column if not exists customer_phone text;
alter table public.jblink_orders add column if not exists delivery_address text;
alter table public.jblink_orders add column if not exists total_text text;
alter table public.jblink_orders add column if not exists details text;

-- JBLINK order push: separate subscriptions from Sanewise, same VAPID keys.
alter table public.push_subscriptions add column if not exists app text not null default 'sanewise';
create index if not exists push_subscriptions_app_idx on public.push_subscriptions(app);
-- Guests/customers must be able to place a checkout order row (webhook then
-- pushes admins). Admins read/update via policies above.
drop policy if exists "checkout insert orders" on public.jblink_orders;
create policy "checkout insert orders" on public.jblink_orders
  for insert to anon, authenticated with check (true);
