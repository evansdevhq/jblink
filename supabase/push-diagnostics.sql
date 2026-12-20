-- JBLINK push diagnostics (read-only). Run in Supabase SQL Editor,
-- project sanewise ghgcrsjwpsywqwxfbhvx. Shows NO secret values and
-- only the endpoint HOST (never the full endpoint/keys).
-- 1) Admin profiles the order push targets:
select p.role, p.is_admin, u.email, p.id as profile_id
from public.jblink_profiles p join auth.users u on u.id = p.id
where p.role in ('owner','manager');
-- 2) Subscription rows for those admins (app must be 'jblink',
--    iPhone host must be web.push.apple.com):
select u.email, s.app, split_part(split_part(s.endpoint,'://',2),'/',1) as endpoint_host,
       s.user_agent, s.created_at, s.updated_at
from public.push_subscriptions s
join public.jblink_profiles p on p.id = s.user_id
join auth.users u on u.id = s.user_id
where p.role in ('owner','manager')
order by s.updated_at desc;
-- 3) What the jblink_orders webhook actually got back from send-push
--    (sent/subscriptions/failures are in the response body):
select created, status_code, left(content, 500) as response
from net._http_response
order by created desc limit 10;
-- 4) Latest orders (webhook fires on insert):
select id, order_ref, customer_name, created_at
from public.jblink_orders order by created_at desc limit 5;
