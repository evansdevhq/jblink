# JBLINK Admin Logins — separate access levels (30 Dec 2026)

Separate admin login (not customer login):
https://jblinkfooties.com.ng/admin/
(Old https://jblinkfooties.com.ng/#/admin still works, nobody is locked out.)

- **Owner — Joshua Augustine** — full control: products/prices/photos,
  orders, delivery/WhatsApp/banner/headline/open-closed in Shop Settings,
  and Admins (add Manager/Staff, remove access).
- **Manager** — products/prices/upload, orders, reviews, complaints.
  Cannot manage admins or shop settings.
- **Staff / Sales** — orders only. Cannot edit prices/products/settings/admins.
- **Customer** — no admin access at all.

First setup (one time): run `supabase/admin-access-levels.sql` in Supabase
SQL Editor (project ghgcrsjwpsywqwxfbhvx). Until that SQL runs, Staff role
and cross-phone Shop Settings cannot save on the server; Owner/Manager
login and product/order admin keep working as before. Joshua logs in with
his own existing email/password — never share it in chat. To add a team
member: they register + verify email first, then Owner adds them in
Admin > Admins choosing Manager or Staff.

---

# JBLINK Admin Logins

Live admin: https://evansdevhq.github.io/jblink/#/admin

Two separate admins, no shared password:

- **Joshua Augustine — Owner admin** — Cobblerjblink1@gmail.com
- **Evans / Solomon Azubuike — Manager admin** — swissgunners@gmail.com

## One-time setup

1. Joshua opens JBLINK, taps **Register**, creates his account with
   **Cobblerjblink1@gmail.com** and a password only he knows, then taps the
   verification link in his email.
2. Evans does the same with **swissgunners@gmail.com** and his own password
   (skip if that account already exists and is verified).
3. Evans opens Supabase Dashboard → project **sanewise**
   (`ghgcrsjwpsywqwxfbhvx`) → **SQL Editor**, pastes all of
   `supabase/admin-roles.sql`, and runs it. The result should list
   Joshua as `owner` and Evans as `manager`. Re-run it any time after a
   late registration; it is safe to re-run.
4. Each admin then logs in at `#/admin` with their own email and password.
   The dashboard header shows their name, role and email.

Never share passwords. A customer account cannot become admin by itself:
roles are granted only by that SQL, and row-level security checks the
role against the signed-in email on the server.

## What admins can do

- **Products & Prices:** search, set/change a price, **Reduce 10%** in one
  tap, **Edit** name / Men-Women / category / sizes / price, replace the
  photo, apply a custom % reduction, hide or restore a style.
- **Bulk prices:** reduce or raise many prices at once by percent
  (e.g. `-10` = reduce 10%) for search results or all visible products.
- **Upload Footwear:** new style with photo from phone gallery/camera,
  name, category, sizes and price. Photos upload to Supabase Storage
  bucket `jblink-product-images`.
- **Reviews / Complaints:** approve or delete reviews, resolve complaints.
- **Orders:** online orders, Refresh, **Print Orders**.
- **Print Catalogue:** printable price catalogue with photos, sizes, prices.

Changes save to Supabase (`jblink_products`) so every customer sees them;
if the network or grant is missing, the app says "saved on this device
only" instead of pretending.

## Cart checkout: ONE Order button, customer stays on site

Checkout builds one professional order (ref, items, sizes, colours,
picture links, unit prices, subtotals, total, customer name/phone/address).
There is a single **Order** button — no separate WhatsApp/email buttons,
and tapping it does **not** take the customer to WhatsApp or open their
mail app. One tap, in order:

1. Saves the order to Supabase `jblink_orders` (shows in Admin → Orders).
2. That insert triggers the database webhook: every JBLINK admin phone
   rings immediately ("JBLINK, confirm order") and the
   `send-push` Edge Function emails Joshua and the customer server-side.
3. The customer stays on the website and sees an "Order received"
   confirmation with the order reference. The cart clears.

Custom Order works the same way (name, phone and email required):
one **Order** button saves in-app, rings admin, emails both sides,
and shows the Order received pop-up on site. WhatsApp is customer care / complaints only — never the order route.
The customer gets an “Order received” pop-up and a confirmation email
(“JBLINK has received your order”); Joshua gets the order pop-up,
an admin email and the ringing voice alert.

Email setup (one time, Evans/Joshua approval): add a `RESEND_API_KEY`
secret in Supabase Edge Functions secrets, and ideally
`JBLINK_ORDER_EMAIL_FROM` with a verified sender domain (until then the
Resend test sender is used, which only delivers to the Resend account
owner). Without the key, push + in-app order still work and email is
skipped — the function reports `email: skipped-no-resend-key`. After
adding secrets, redeploy `send-push` from
`supabase/functions/send-push/index.ts` (Verify JWT off).

## New-order push notification

Admins hear **“JBLINK, confirm order”** even when JBLINK is
closed, reusing the Sanewise push infrastructure (same Supabase project and
VAPID keys) with separate `app='jblink'` subscriptions, so Sanewise and
JBLINK alerts never mix.

Setup tap (each admin, on their own phone):
1. Open JBLINK Admin and log in (Joshua owner / Evans manager).
2. Tap the green **Turn On Order Notifications** button.
3. Tap **Allow**. A test notification should arrive.
4. Keep mobile data on and sound up. No website can ring over silent mode
   or Do Not Disturb. iPhone: install JBLINK to Home Screen first (iOS 16.4+).

One-time server steps for Evans (parent/browser can do with him signed in):
1. Run `supabase/admin-roles.sql` (adds `app` column + checkout insert).
2. Redeploy Edge Function `send-push` from
   `supabase/functions/send-push/index.ts` (Verify JWT off, secrets already set).
3. Database Webhooks: add `send-push-jblink-orders` — table
   `jblink_orders`, INSERT only, type Supabase Edge Functions → `send-push`.

While the admin page is open, new orders pop up “Order from [customer
name]” with the ringing voice, Orders-tab badge and page-title alert
(15-second check, plus on focus).

Voice alarm: when a new order arrives while JBLINK Admin is open, the phone
pops up “Order from [customer name]” and speaks “JBLINK, confirm order”
with a ringing tone every 4.5 seconds until the admin taps **Accept / Attend**. Browser limit, plainly: no website can loop voice
while fully closed — closed-app alerts are persistent push notifications
with strong vibration and an Accept / Attend button; tapping it opens
Admin and starts the voice alarm.

## Email verification redirect (localhost fix, 20 Dec 2026)

Cause: JBLINK and Sanewise share one Supabase project (`sanewise`,
`ghgcrsjwpsywqwxfbhvx`). Neither app passed `emailRedirectTo`, so Supabase
used its default Site URL, `http://localhost:3000`, and the verification
link landed on "localhost refused to connect" on Joshua's phone.

Frontend fix (deployed): JBLINK signup/resend now passes
`emailRedirectTo: "https://evansdevhq.github.io/jblink/"`, and Sanewise
signup/resend passes `https://evansdevhq.github.io/sanewise/`. If a login
fails with "email not confirmed", JBLINK automatically resends a fresh
verification email with the correct link.

Dashboard step still required (Evans signed in to Supabase, or parent
browser task): Dashboard → project **sanewise** → **Authentication → URL
Configuration**:

- **Site URL** (only one is allowed — use the main app):
  `https://evansdevhq.github.io/sanewise/`
- **Redirect URLs** — add both, one per line:
  - `https://evansdevhq.github.io/sanewise/**`
  - `https://evansdevhq.github.io/jblink/**`
- Save. Remove any `localhost` entries.

Without the Redirect URLs allow-list, Supabase ignores `emailRedirectTo`
and falls back to the Site URL.

Joshua's already-sent link: Supabase verifies the email before redirecting,
so his account may already be confirmed despite the localhost page — he
should simply try logging in at https://evansdevhq.github.io/jblink/#/admin.
If it says email not confirmed, that login attempt now triggers a new
verification email; he opens the newest link after the dashboard step above
is saved, then logs in.

## Manage Admins (private, approval only)

There is **no public admin link anywhere** on the website (no menu,
footer, login or profile link, and no technical wording in customer
screens). Admin is reached only by the direct private URL
`https://evansdevhq.github.io/jblink/#/admin` (Evans / Joshua / Muse).

Nobody can create an admin account publicly: registration always creates
a **customer** account (enforced server-side). Inside the dashboard,
**Manage Admins** lets an existing admin request/add a team member by
name + verified account email, approve/reject pending requests, see
current admins, and (Owner only) remove a Manager Admin. If the person
has not registered and verified yet, the request stays pending until
they do, then Approve grants access. One-time setup: run
`supabase/manage-admins.sql`, redeploy `send-push`, and set the Resend
secrets for order emails (see BROWSER-SUPABASE-STEPS.md).

## Stay logged in (2026-12-20, v15)
- Admin login is persistent on that phone/browser: login once, refresh/close/reopen and the dashboard restores automatically. Only tapping **Logout**, clearing Safari website data, or deleting the home-screen app removes it.
- JBLINK now uses its own session storage key (`jblink-auth-token`), separate from Sanewise on the same domain, so the two apps no longer sign each other out. An existing admin login is migrated automatically on first load of v15.
- iPhone: login **inside the home-screen app** (not Safari tab). Safari and the home-screen app have separate storage on iOS, so a Safari login does not carry into the app.
- Closed-app order pop-up: data on, sound up, Silent switch OFF, Focus/Do Not Disturb OFF, notifications allowed, Turn On Order Notifications tapped inside the home-screen app, Send Test confirmed with app closed. Pop-up comes immediately when the order comes only — no repeat alerts. The human voice "JBLINK, please confirm order" plays when Admin is open / when the pop-up is tapped; while fully closed iOS/Android play the phone notification sound + vibration (no website can play a custom voice or ring over Silent/Focus while closed).

## JBLINK Admin web app + order voice (30 Dec 2026, v53)

Installable admin app (separate from customer shop):
https://jblinkfooties.com.ng/admin/

- Android Chrome: open the admin link, tap **Install Admin App**.
- iPhone Safari: open the admin link, tap **Share → Add to Home Screen → Add**.
- Laptop Chrome/Edge: click the install icon in the address bar.
- Open **JBLINK Admin** from the home-screen icon; login stays saved.
- Tap **Enable order voice** once, then **Test voice**. The only voice is
  **“J-Blink. Confirm order.”** — no bell. It plays on new order and on
  Accept/confirm when the app is open. Locked/fully-closed pop-up depends
  on the phone's notification settings; silent/Do Not Disturb can stop it.
- Admin sections: Overview, Orders, Products, Prices, Upload, Admins
  (Owner), Reviews, Complaints, Shop Settings (Owner), Alerts & Voice, Help.
- Staff: Overview/Orders/Alerts/Help. Manager: no Admins/Settings.
  Customer: no admin access.
- Gate unchanged: run `supabase/admin-access-levels.sql` once for Staff
  role + cross-phone Shop Settings server enforcement.
