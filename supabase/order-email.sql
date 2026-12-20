-- JBLINK customer confirmation email: store the customer's email on the
-- order row (the frontend also puts "Email: ..." in details and falls
-- back gracefully until this runs). Safe to re-run. Project: sanewise
-- (ghgcrsjwpsywqwxfbhvx), SQL Editor.
alter table public.jblink_orders add column if not exists customer_email text;
notify pgrst, 'reload schema';
select column_name from information_schema.columns
where table_schema='public' and table_name='jblink_orders'
order by ordinal_position;
