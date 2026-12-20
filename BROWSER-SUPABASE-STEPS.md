# JBLINK order ringing — parent browser steps (Evans signed in to Supabase)

Goal: tapping the single **Order** button in JBLINK checkout saves the order
to `jblink_orders`, and that insert immediately rings every JBLINK admin
phone ("JBLINK, new order, kindly respond"), even with the app closed.

Project: **sanewise** (`ghgcrsjwpsywqwxfbhvx`) — JBLINK and Sanewise share it.
Already done and verified earlier: admin-roles.sql ran (Joshua =
cobblerjblink1@gmail.com, owner, is_admin true; Evans manager row pending
his own registration in this project), Auth URL Configuration fixed
(Site URL sanewise, redirect URLs sanewise/** + jblink/**), push secrets
saved (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, WEBHOOK_SECRET),
Joshua's phone registered for JBLINK order alerts.

## Step 1 — Redeploy the send-push Edge Function (updated code)

The deployed function is the older Sanewise-only version. The updated code
adds the `jblink_orders` case, the JBLINK test alert, and server-side
order email to Joshua (Resend, if RESEND_API_KEY secret is set).

1. Open https://supabase.com/dashboard/project/ghgcrsjwpsywqwxfbhvx/functions/send-push
2. Replace the function code with the full contents of
   `supabase/functions/send-push/index.ts` from the evansdevhq/jblink repo
   (https://github.com/evansdevhq/jblink/blob/main/supabase/functions/send-push/index.ts).
   Do not change any secret values.
3. Keep **Verify JWT off** (the function does its own webhook auth).
4. Deploy, and confirm the deploy succeeds.

## Step 2 — Add the jblink_orders webhook

1. Open https://supabase.com/dashboard/project/ghgcrsjwpsywqwxfbhvx/integrations/webhooks/webhooks
2. Create webhook:
   - Name: `send-push-jblink-orders`
   - Table: `public.jblink_orders`
   - Events: **INSERT only**
   - Type: **Supabase Edge Functions**
   - Function: `send-push`
   - Auth: automatic (no custom header needed)
3. Save. Confirm it appears in the list beside the four Sanewise webhooks
   (send-push-messages, send-push-group-messages, send-push-calls,
   send-push-posts).

## Step 3 — Test end to end

1. Joshua: JBLINK Admin → **Send Test Notification**. A persistent
   "JBLINK, new order, kindly respond" notification should arrive.
2. Place a real test order from the shop cart with the single **Order**
   button while Joshua's JBLINK app is closed. His phone should ring/vibrate
   with the order alert; tapping it opens Admin and starts the voice alarm.
3. Confirm the order also appears in Admin → Orders.

## Honest limits

- No website can ring over silent mode / Do Not Disturb, and voice cannot
  loop while the app is fully closed: closed-app alert is a persistent push
  with strong vibration + Accept / Attend; voice starts when Admin opens.
- Email: server-side only. The Order button never opens WhatsApp or the
  customer's mail app. On the jblink_orders webhook, send-push emails
  Joshua (cobblerjblink1@gmail.com) via Resend if a RESEND_API_KEY secret
  is set (plus JBLINK_ORDER_EMAIL_FROM with a verified sender domain for
  reliable delivery) — set those secrets only with Evans/Joshua approval,
  then redeploy send-push. Without the key, email is skipped and the
  push/in-app alert still rings. Customer stays on site and sees an
  "Order received" confirmation.
