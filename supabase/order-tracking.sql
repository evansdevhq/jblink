-- JBLINK order tracking. Run once in Supabase SQL Editor (project ghgcrsjwpsywqwxfbhvx). Safe to re-run.
alter table public.jblink_orders add column if not exists tracking_history jsonb not null default '[]'::jsonb;
alter table public.jblink_orders add column if not exists updated_at timestamptz;
create or replace function public.jblink_track_order(p_order_ref text, p_phone text)
returns table(order_ref text,status text,total_text text,created_at timestamptz,updated_at timestamptz,tracking_history jsonb,pickup_junction text)
language sql stable security definer set search_path=public as $$
 select o.order_ref,o.status,o.total_text,o.created_at,o.updated_at,o.tracking_history,o.pickup_junction
 from public.jblink_orders o
 where upper(o.order_ref)=upper(trim(p_order_ref))
 and right(regexp_replace(coalesce(o.customer_phone,''),'\D','','g'),10)
   = right(regexp_replace(coalesce(p_phone,''),'\D','','g'),10)
 and length(regexp_replace(coalesce(p_phone,''),'\D','','g'))>=10
 limit 1;
$$;
revoke all on function public.jblink_track_order(text,text) from public;
grant execute on function public.jblink_track_order(text,text) to anon, authenticated;
alter table public.jblink_orders add column if not exists pickup_junction text;
