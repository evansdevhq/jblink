-- JBLINK Manage Admins (private, approval only). Run once in the
-- Supabase SQL Editor, project sanewise (ghgcrsjwpsywqwxfbhvx).
-- Safe to re-run. Public registration always creates a CUSTOMER;
-- only an existing admin can grant/remove admin access.

alter table public.jblink_profiles add column if not exists email text;
update public.jblink_profiles p set email = lower(u.email)
  from auth.users u where u.id = p.id and (p.email is null or p.email = '');
alter table public.jblink_orders add column if not exists customer_email text;

-- Admin = approved owner/manager profile (no longer only two emails,
-- so Manage Admins can add team members; founding admins unchanged).
create or replace function public.jblink_is_admin()
returns boolean language sql stable security definer set search_path=public as $$
  select exists (select 1 from public.jblink_profiles p
    where p.id = auth.uid() and p.is_admin = true
      and p.role in ('owner','manager'));
$$;

-- Role changes: only an existing admin (or dashboard/service) may grant
-- or remove admin access. A customer can never promote themselves.
create or replace function public.jblink_protect_role()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if current_user not in ('postgres','service_role','supabase_admin')
     and not public.jblink_is_admin()
     and (new.role is distinct from old.role
          or new.is_admin is distinct from old.is_admin) then
    raise exception 'Admin access can only be granted by an existing JBLINK admin';
  end if;
  return new;
end $$;
drop trigger if exists jblink_protect_role_trg on public.jblink_profiles;
create trigger jblink_protect_role_trg before update on public.jblink_profiles
  for each row execute function public.jblink_protect_role();

-- Public insert stays customer-only; admins may update profiles (grant).
drop policy if exists "own profile insert" on public.jblink_profiles;
create policy "own profile insert" on public.jblink_profiles
  for insert with check (auth.uid()=id and role='customer'
    and coalesce(is_admin,false)=false);
drop policy if exists "admin update profiles" on public.jblink_profiles;
create policy "admin update profiles" on public.jblink_profiles
  for update using (public.jblink_is_admin())
  with check (public.jblink_is_admin());

-- Admin requests: visible/usable by admins only, never public.
create table if not exists public.jblink_admin_requests (
  id bigint generated always as identity primary key,
  email text not null,
  full_name text,
  requested_role text not null default 'manager'
    check (requested_role in ('manager')),
  note text,
  status text not null default 'pending'
    check (status in ('pending','approved','rejected')),
  requested_by uuid,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.jblink_admin_requests enable row level security;
drop policy if exists "admins only admin requests" on public.jblink_admin_requests;
create policy "admins only admin requests" on public.jblink_admin_requests
  for all using (public.jblink_is_admin())
  with check (public.jblink_is_admin());

notify pgrst, 'reload schema';
select email, role, is_admin from public.jblink_profiles
where role in ('owner','manager') order by role;
