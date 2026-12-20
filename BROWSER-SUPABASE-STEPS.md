# URGENT 20 Dec 11:26 — Joshua iPhone: nothing came (closed app)

Frontend v16 + send-push diagnostics are in the repo. Parent browser, in order:
1. Redeploy `send-push` from repo `supabase/functions/send-push/index.ts`
   (Verify JWT OFF). Deployed copy still has the removed reminder block;
   new copy returns `sent/subscriptions/endpointHosts/failures[{status,host,reason}]`.
2. SQL Editor: run `supabase/push-diagnostics.sql` (read-only). Read:
   - No `app='jblink'` row / host not `web.push.apple.com` = Joshua never
     subscribed from the installed home-screen app (or row was auto-deleted
     after a 410). Fix is on his phone, step 3.
   - Webhook response `sent:0, subscriptions:0` = row/linkage problem.
   - `failures 401/403 VapidPkHashMismatch/BadJwtToken` = VAPID secret pair
     does not match the public key in the app — rotate/re-paste secrets.
   - `sent>=1` via web.push.apple.com = Apple accepted it; problem is on
     the phone (not home-screen app, notifications off for Jblink, Focus/
     Silent, or iOS <16.4). SW v16 now shows an iOS-safe plain
     notification first with fallback.
3. Joshua: open Jblink FROM HOME-SCREEN ICON → Admin (stays logged in) →
   tap **Send Test Notification** once. It auto-repairs a stale
   subscription and leaves a permanent **Push check:** line — screenshot it.
   Then close app completely, Evans places test order.
4. Check Edge Function logs for `push result` / `push failed` lines.

# JBLINK order ringing — parent browser steps (Evans signed in to Supabase)

Goal: tapping the single **Order** button in JBLINK checkout saves the order
to `jblink_orders`, and that insert immediately rings every JBLINK admin
phone ("JBLINK, confirm order"), even with the app closed.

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
   "JBLINK, confirm order" notification should arrive.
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

## Step 4 — Manage Admins + customer email columns (new, 20 Dec 2026)

1. SQL Editor: run `supabase/manage-admins.sql` from the repo. It adds
   `jblink_profiles.email`, `jblink_orders.customer_email`, the
   admins-only `jblink_admin_requests` table, and lets an existing admin
   grant/remove Manager Admin access from Manage Admins. Public
   registration stays customer-only. Verify the final select lists
   Joshua (owner) and Evans (manager, once registered).
2. Redeploy `send-push` again from the updated repo file (order pop-up
   title “Order from [customer]”, voice line “JBLINK, confirm order”,
   admin + customer Resend emails). Verify JWT stays off. The existing
   `send-push-jblink-orders` webhook needs no change.
3. Order emails actually send only with a `RESEND_API_KEY` secret
   (plus `JBLINK_ORDER_EMAIL_FROM` verified sender domain; the Resend
   test sender only delivers to the Resend account owner). Set with
   Evans/Joshua approval, then redeploy. Until then the function reports
   `email_admin/email_customer: skipped-no-resend-key` and the pop-up +
   ringing still work — do not tell Joshua email is live until a test
   order email arrives for both Joshua and the customer.
4. Test: guest cart Order with a real customer email → customer sees
   “Order received” pop-up and stays on site; Joshua (app closed) gets
   “Order from [name]” pop-up notification, taps it, voice repeats
   “JBLINK, confirm order” until Accept / Attend; both emails arrive.

## If email arrives but no pop-up/sound (diagnosis, 20 Dec 2026)

Email arriving proves the order insert + webhook + function ran. Push
then depends on Joshua's phone subscription row (`app='jblink'`,
linked to his owner profile) and phone notification settings.

Frontend self-heal (v11): every admin session re-registers the phone's
subscription, a rotated subscription resubscribes automatically, the
banner checks the real subscription (not a saved flag), and
**Send Test Notification** now reports the real result (sent count or
failure status). In-app detection is by unseen order reference with a
5-second check, so a new order pops up and rings while Admin is open.

Parent/browser checks, in order:
1. Redeploy `send-push` (diagnostics version) — test/webhook responses
   now include `sent`, `subscriptions`, `failures:[{status}]`.
2. Joshua opens Admin (refresh/reopen so v11 loads), taps
   **Send Test Notification**, and reports the exact toast + whether a
   pop-up arrived. `sent>0` but nothing seen = phone settings
   (JBLINK/Chrome notifications allowed, sound on, not silent/DND,
   battery saver not killing Chrome). `subscriptions:0` = his row is
   missing/wrong user/app — check `push_subscriptions` for his
   `user_id`, `app='jblink'`. Failure 401/403 = VAPID key mismatch
   (secret pair must match the public key in the app); 404/410 rows are
   auto-removed and his next Admin open re-registers.
3. Confirm his profile row: role `owner`, `is_admin=true` (the push
   recipient list is owner/manager profiles).
4. Test order insert, then confirm pop-up + “JBLINK, confirm order”
   voice until Accept / Attend, with the app open and again closed.

## Joshua on iPhone (root cause check)

iOS web push only works for an **installed home-screen web app on
iOS 16.4+** — never from a Safari/Chrome tab. If Joshua only opened
JBLINK in a browser tab, no subscription can ring, while email still
arrives. The Admin dashboard now shows him the exact steps when it
detects iPhone-not-installed: update iOS → Safari Share → Add to Home
Screen → open Jblink from the home icon → login Admin → Turn On Order
Notifications → Allow → Send Test Notification. Manifest/icons/apple
meta are set for standalone install. No app can ring over Silent mode
or Do Not Disturb/Focus — say so plainly, never promise a bypass.
WhatsApp stays complaints/customer care only; the app pop-up is the
primary order alert, email is secondary.
