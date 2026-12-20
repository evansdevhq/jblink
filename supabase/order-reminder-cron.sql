-- JBLINK closed-app repeat reminders.
-- PREREQUISITE (one time, in Supabase Dashboard):
--   1. Redeploy Edge Function send-push from supabase/functions/send-push/index.ts
--      (Verify JWT OFF).
--   2. Vault: create secret named service_role_key containing this project's
--      service_role key (Dashboard -> Settings -> API). Never commit it.
-- Then run this whole file in SQL Editor. Safe to re-run.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('jblink-order-reminders')
where exists (select 1 from cron.job where jobname = 'jblink-order-reminders');

select cron.schedule(
  'jblink-order-reminders',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://ghgcrsjwpsywqwxfbhvx.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'service_role_key' limit 1)
    ),
    body := '{"reminder":true}'::jsonb,
    timeout_milliseconds := 20000
  );
  $$
);

-- Verify: job exists and is active.
select jobname, schedule, active from cron.job
where jobname = 'jblink-order-reminders';
