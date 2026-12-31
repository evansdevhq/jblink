// Sanewise Web Push sender (Supabase Edge Function).
// Secrets required: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
// Order emails (Jumia style, no WhatsApp): RESEND_API_KEY (+
// JBLINK_ORDER_EMAIL_FROM with a verified sender domain;
// JBLINK_ORDER_EMAIL_TO defaults to Joshua). On each jblink_orders
// insert the admin AND the customer are emailed.
// Android order alerts (JBLINK app, package ng.com.jblinkfooties.app):
// FCM_SERVICE_ACCOUNT_JSON is the Firebase service-account JSON for
// project jblink-footies, stored ONLY as a Supabase secret. When it is
// absent, FCM is skipped gracefully and the response carries
// fcm: "skipped-no-fcm-secret"; web push and email still run. Sends go
// to the FCM topic 'orders' plus device tokens in
// public.jblink_device_tokens (see supabase/device-tokens.sql).
// WEBHOOK_SECRET is optional (see webhook auth below). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided
// by Supabase automatically. The private VAPID key must never be committed
// to GitHub or placed in the browser code.
// deno-lint-ignore-file no-explicit-any
import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import webpush from "npm:web-push@3.6.7";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);
webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") || "mailto:swissgunners@gmail.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

const APP = "https://evansdevhq.github.io/sanewise/";

function snippet(record: any): string {
  if (record.audio_url) return "Voice note";
  const body = String(record.body ?? record.content ?? "");
  if (body.startsWith("data:image/")) return "Photo";
  if (body.startsWith("__SANE_GROUP_REQUEST__")) return "Requested to join your group";
  return body.replace(/^\[reply\] [^:\n]+: [^\n]*\n/, "").slice(0, 120) || "New activity on Sanewise";
}

// Server-side order emails. The customer never leaves the website and
// no WhatsApp/mailto is used: this runs in the Edge Function when the
// jblink_orders webhook fires. Without a RESEND_API_KEY secret email is
// skipped (push pop-up + ringing still work), and it never throws, so
// email can never block the ringing alert.
function customerEmailOf(r: any): string {
  const direct = String(r.customer_email || "").trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(direct)) return direct;
  const m = String(r.details || "").match(/Email:\s*([^\s]+@[^\s]+\.[^\s]+)/i);
  return m ? m[1].trim() : "";
}
async function sendResend(key: string, from: string, to: string, subject: string, text: string): Promise<string> {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    if (!res.ok) {
      console.error("order email failed", to, res.status, await res.text().catch(() => ""));
      return "failed-" + res.status;
    }
    return "sent";
  } catch (e: any) {
    console.error("order email error", e?.message || e);
    return "failed";
  }
}
async function emailJblinkOrder(r: any): Promise<{ email: string; email_admin: string; email_customer: string }> {
  const key = Deno.env.get("RESEND_API_KEY") || "";
  if (!key) return { email: "skipped-no-resend-key", email_admin: "skipped-no-resend-key", email_customer: "skipped-no-resend-key" };
  const adminTo = Deno.env.get("JBLINK_ORDER_EMAIL_TO") || "cobblerjblink1@gmail.com";
  const from = Deno.env.get("JBLINK_ORDER_EMAIL_FROM") || "JBLINK Footies <onboarding@resend.dev>";
  const ref = r.order_ref || ("#" + r.id);
  const who = r.customer_name || "a customer";
  const details = String(r.details || "").replace(/\*/g, "");
  const orderText = details || [
    `Order ref: ${ref}`,
    r.customer_name ? `Customer: ${r.customer_name}` : "",
    r.customer_phone ? `Phone: ${r.customer_phone}` : "",
    r.delivery_address ? `Delivery address: ${r.delivery_address}` : "",
    r.total_text ? `Total: ${r.total_text}` : "",
  ].filter(Boolean).join("\n");
  // 1) Admin email: somebody has ordered — confirm it.
  const email_admin = await sendResend(key, from, adminTo,
    `Order from ${who} — JBLINK, please confirm order ${ref}${r.total_text ? " — " + r.total_text : ""}`,
    `JBLINK, please confirm order.\n\nOrder from ${who}.\n\n${orderText}\n\nOpen JBLINK Admin: https://jblinkfooties.com.ng/admin/`);
  // 2) Customer email: JBLINK has received your order.
  const custTo = customerEmailOf(r);
  const email_customer = custTo ? await sendResend(key, from, custTo,
    `JBLINK has received your order ${ref}`,
    `Hello ${who},\n\nJBLINK Footies has received your order ${ref}${r.total_text ? " (" + r.total_text + ")" : ""}. ` +
    `Joshua has been alerted and will contact you${r.customer_phone ? " on " + r.customer_phone : ""} to confirm availability, final price, production time and delivery. No payment until you agree.\n\n${orderText}\n\nThank you for ordering from JBLINK Footies.\nCustomer care (complaints/help): WhatsApp 0802 434 7260`)
    : "skipped-no-customer-email";
  return { email: email_admin, email_admin, email_customer };
}

async function recipientsFor(table: string, r: any): Promise<{ ids: string[]; payload: any; urgency: string; ttl: number; app?: string } | null> {
  if (table === "messages") {
    if (!r.receiver_id || String(r.body || "").startsWith("__SANE_REACT__") || String(r.body || "").startsWith("__SANE_GROUP_") && !String(r.body).startsWith("__SANE_GROUP_REQUEST__")) return null;
    return { ids: [r.receiver_id], urgency: "high", ttl: 86400, payload: {
      type: "message", title: `New message from ${r.sender_name || "Someone"}`,
      body: snippet(r), tag: `sanewise-msg-${r.sender_id}`,
      url: `./?view=chat&with=${r.sender_id}`, view: "chat", with: r.sender_id } };
  }
  if (table === "group_messages") {
    const { data } = await supabase.from("group_members").select("user_id,status").eq("group_id", r.group_id);
    const ids = (data || []).filter((m: any) => m.user_id !== r.sender_id && String(m.status || "").toLowerCase() !== "pending").map((m: any) => m.user_id);
    const { data: group } = await supabase.from("groups").select("name").eq("id", r.group_id).maybeSingle();
    return { ids, urgency: "high", ttl: 86400, payload: {
      type: "group", title: group?.name || "Group message",
      body: `${r.sender_name || "Someone"}: ${snippet(r)}`, tag: `sanewise-group-${r.group_id}`,
      url: `./?view=group&group=${r.group_id}`, view: "group", group: r.group_id } };
  }
  if (table === "calls") {
    if (!r.receiver_id || String(r.status || "").toLowerCase() !== "ringing") return null;
    return { ids: [r.receiver_id], urgency: "high", ttl: 60, payload: {
      type: "call", title: "Incoming Sanewise voice call",
      body: `${r.caller_name || "Someone"} is calling you. Tap to open Sanewise.`,
      tag: `sanewise-call-${r.id}`, url: "./?view=chat&with=" + r.caller_id, view: "chat", with: r.caller_id } };
  }
  if (table === "posts") {
    const { data } = await supabase.from("friendships").select("requester_id,addressee_id,status")
      .or(`requester_id.eq.${r.author_id},addressee_id.eq.${r.author_id}`);
    const ids = (data || []).filter((f: any) => String(f.status || "").toLowerCase() === "accepted")
      .map((f: any) => f.requester_id === r.author_id ? f.addressee_id : f.requester_id);
    return { ids, urgency: "normal", ttl: 86400, payload: {
      type: "post", title: `${r.author_name || "Someone"} posted on Sanewise`,
      body: snippet(r), tag: `sanewise-post-${r.id}`, url: "./?view=home", view: "home" } };
  }
  if (table === "jblink_orders") {
    const { data } = await supabase.from("jblink_profiles").select("id,role")
      .in("role", ["owner", "manager"]);
    const ids = (data || []).map((p: any) => p.id);
    const ref = r.order_ref || ("#" + r.id);
    const total = r.total_text ? ` · ${r.total_text}` : "";
    return { ids, app: "jblink", urgency: "high", ttl: 86400, payload: {
      type: "order", title: `Order from ${r.customer_name || "a customer"}`,
      body: `JBLINK, please confirm order · Order ${ref}${total}. Tap to open JBLINK Admin.`,
      tag: `jblink-order-${r.id}`, url: "https://jblinkfooties.com.ng/admin/",
      customerName: r.customer_name || "", ref } };
  }
  return null;
}

async function sendToUsers(ids: string[], payload: any, urgency: string, ttl: number, app = "sanewise") {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return { sent: 0, removed: 0, subscriptions: 0, recipients: 0, endpointHosts: [], failures: [] };
  const { data: subs, error } = await supabase.from("push_subscriptions")
    .select("id,endpoint,p256dh,auth,app").in("user_id", unique)
    .or(app === "jblink" ? "app.eq.jblink" : "app.eq.sanewise,app.is.null");
  if (error) throw error;
  let sent = 0, removed = 0;
  const failures: { status: number; host: string; reason: string }[] = [];
  const endpointHosts = [...new Set((subs || []).map((s: any) => {
    try { return new URL(s.endpoint).host; } catch { return "unknown"; }
  }))];
  await Promise.all((subs || []).map(async (s: any) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ ...payload, timestamp: Date.now() }),
        { urgency, TTL: ttl, contentEncoding: "aes128gcm" },
      );
      sent++;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) {
        await supabase.from("push_subscriptions").delete().eq("id", s.id);
        removed++;
      } else {
        // Surface the push service's own reason (e.g. Apple
        // VapidPkHashMismatch / BadJwtToken) so a 401/403 is
        // diagnosable from the admin Push check line, not just logs.
        let reason = "";
        try { reason = String(JSON.parse(e?.body || "{}").reason || ""); } catch { reason = ""; }
        let host = "unknown";
        try { host = new URL(s.endpoint).host; } catch { /* keep unknown */ }
        failures.push({ status: e?.statusCode || 0, host, reason });
        console.error("push failed", host, e?.statusCode, reason, e?.body || e?.message);
      }
    }
  }));
  console.log("push result", JSON.stringify({ app, recipients: unique.length,
    subscriptions: (subs || []).length, sent, removed, endpointHosts, failures }));
  return { sent, removed, subscriptions: (subs || []).length,
    recipients: unique.length, endpointHosts, failures };
}


// ================= FCM (Android app order alerts) =================
// HTTP v1 API with an OAuth2 access token minted from the service
// account in the FCM_SERVICE_ACCOUNT_JSON secret (RS256 JWT signed
// with WebCrypto; no key material ever leaves the server). Every
// failure is reported as a status field, never thrown, so FCM can
// never block web push or email.
let fcmTokenCache: { token: string; expiresAt: number } | null = null;

function b64url(bytes: Uint8Array): string {
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlText(text: string): string {
  return b64url(new TextEncoder().encode(text));
}

async function fcmAccessToken(sa: any): Promise<string> {
  if (fcmTokenCache && fcmTokenCache.expiresAt > Date.now() + 60000) {
    return fcmTokenCache.token;
  }
  const now = Math.floor(Date.now() / 1000);
  const header = b64urlText(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64urlText(JSON.stringify({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const pem = String(sa.private_key || "")
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${claims}`),
  );
  const jwt = `${header}.${claims}.${b64url(new Uint8Array(signature))}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  if (!res.ok) throw new Error("fcm oauth " + res.status);
  const data = await res.json();
  fcmTokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in || 3600) * 1000),
  };
  return fcmTokenCache.token;
}

async function fcmSendOne(
  projectId: string, accessToken: string, target: any,
  title: string, body: string, data: Record<string, string>,
): Promise<{ ok: boolean; status: string }> {
  try {
    const res = await fetch(
      `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: {
            ...target,
            notification: { title, body },
            data,
            android: {
              priority: "high",
              notification: { sound: "default", visibility: "PUBLIC" },
            },
          },
        }),
      },
    );
    if (res.ok) return { ok: true, status: "sent" };
    let status = "http-" + res.status;
    try {
      const err = await res.json();
      status = String(err?.error?.details?.[0]?.errorCode ||
        err?.error?.status || status);
    } catch { /* keep http status */ }
    return { ok: false, status };
  } catch (e: any) {
    return { ok: false, status: "error:" + String(e?.message || e).slice(0, 80) };
  }
}

// Sends one order alert to Android: topic 'orders' (admin devices the
// app subscribed) plus every saved device token. Returns status
// fields for the webhook/test response; never throws.
async function sendFcmOrder(
  title: string, body: string, ref: string,
): Promise<Record<string, any>> {
  const raw = Deno.env.get("FCM_SERVICE_ACCOUNT_JSON") || "";
  if (!raw) {
    return { fcm: "skipped-no-fcm-secret", fcm_topic: "skipped",
      fcm_tokens_sent: 0, fcm_tokens_failed: 0, fcm_tokens_removed: 0 };
  }
  let sa: any;
  try {
    sa = JSON.parse(raw);
    if (!sa.project_id || !sa.client_email || !sa.private_key) {
      throw new Error("missing fields");
    }
  } catch {
    return { fcm: "skipped-bad-fcm-secret", fcm_topic: "skipped",
      fcm_tokens_sent: 0, fcm_tokens_failed: 0, fcm_tokens_removed: 0 };
  }
  try {
    const accessToken = await fcmAccessToken(sa);
    const data = {
      type: "order",
      ref: String(ref || ""),
      url: "https://jblinkfooties.com.ng/admin/",
    };
    const topic = await fcmSendOne(sa.project_id, accessToken,
      { topic: "orders" }, title, body, data);
    let sent = 0, failed = 0, removed = 0;
    let tokensStatus = "ok";
    const { data: rows, error } = await supabase
      .from("jblink_device_tokens")
      .select("id,token")
      .eq("app", "jblink")
      .eq("platform", "android")
      .limit(100);
    if (error) {
      // Table not created yet (device-tokens.sql not run): topic send
      // above still counts, token send is reported, not fatal.
      tokensStatus = "table-missing-or-unreadable";
    } else {
      for (const row of rows || []) {
        const r = await fcmSendOne(sa.project_id, accessToken,
          { token: row.token }, title, body, data);
        if (r.ok) sent++;
        else {
          failed++;
          if (r.status === "UNREGISTERED" || r.status === "INVALID_ARGUMENT") {
            await supabase.from("jblink_device_tokens").delete().eq("id", row.id);
            removed++;
          }
        }
      }
    }
    const fcm = topic.ok || sent > 0 ? "sent" : "failed";
    console.log("fcm result", JSON.stringify({
      fcm, topic: topic.status, tokensStatus, sent, failed, removed,
    }));
    return { fcm, fcm_topic: topic.status, fcm_tokens: tokensStatus,
      fcm_tokens_sent: sent, fcm_tokens_failed: failed,
      fcm_tokens_removed: removed };
  } catch (e: any) {
    console.error("fcm error", e?.message || e);
    return { fcm: "failed", fcm_topic: "error:" + String(e?.message || e).slice(0, 80),
      fcm_tokens_sent: 0, fcm_tokens_failed: 0, fcm_tokens_removed: 0 };
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  try {
    const body = await req.json().catch(() => ({}));
    // Authenticated self-test: { "test": true } with the user's JWT.
    if (body.test === true) {
      const auth = req.headers.get("Authorization") || "";
      const { data: { user } } = await supabase.auth.getUser(auth.replace("Bearer ", ""));
      if (!user) return Response.json({ error: "Sign in required" }, { status: 401 });
      const isJblink = body.app === "jblink";
      const result = await sendToUsers([user.id], isJblink ? {
        type: "order", title: "Order from Test Customer",
        body: "JBLINK, please confirm order — test alert. Closed-app order pop-ups are working on this phone.",
        tag: "jblink-order-test", url: "https://jblinkfooties.com.ng/admin/",
      } : {
        type: "test", title: "Sanewise push test",
        body: "Closed-app notifications are working on this phone.",
        tag: "sanewise-push-test", url: "./?view=notifications", view: "notifications",
      }, "high", 300, isJblink ? "jblink" : "sanewise");
      const fcm = isJblink
        ? await sendFcmOrder("Order from Test Customer",
            "JBLINK, please confirm order — test alert. Android order pop-ups are working on this phone.",
            "test")
        : {};
      return Response.json({ ok: true, ...result, ...fcm });
    }
    // Database webhook auth: accept Supabase's own service key, which the
    // Dashboard adds automatically for "Supabase Edge Functions" webhooks
    // (Authorization: Bearer <service_role> or apikey: <secret key>), or
    // the custom shared-secret header if configured.
    const bearer = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const apikey = req.headers.get("apikey") || "";
    let secretKeys: string[] = [];
    try { secretKeys = Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}")); } catch {}
    const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const webhookSecret = Deno.env.get("WEBHOOK_SECRET") || "";
    const presented = [bearer, apikey].filter(Boolean);
    const authorised =
      presented.some((k) => (serviceRole && k === serviceRole) || secretKeys.includes(k)) ||
      (webhookSecret && req.headers.get("x-sanewise-webhook-secret") === webhookSecret);
    if (!authorised) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const table = String(body.table || "");
    const record = body.record || {};
    if (body.type && body.type !== "INSERT") return Response.json({ ok: true, skipped: body.type });
    const plan = await recipientsFor(table, record);
    if (!plan) return Response.json({ ok: true, skipped: table });
    const result = await sendToUsers(plan.ids, plan.payload, plan.urgency, plan.ttl, plan.app || "sanewise");
    const email = table === "jblink_orders" ? await emailJblinkOrder(record) : {};
    const fcm = table === "jblink_orders"
      ? await sendFcmOrder(plan.payload.title, plan.payload.body,
          String(record.order_ref || ("#" + record.id)))
      : {};
    return Response.json({ ok: true, table, ...result, ...email, ...fcm });
  } catch (e: any) {
    console.error(e);
    return Response.json({ error: String(e?.message || e) }, { status: 500 });
  }
});
