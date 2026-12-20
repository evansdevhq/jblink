// Sanewise Web Push sender (Supabase Edge Function).
// Secrets required: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
// Order emails (Jumia style, no WhatsApp): RESEND_API_KEY (+
// JBLINK_ORDER_EMAIL_FROM with a verified sender domain;
// JBLINK_ORDER_EMAIL_TO defaults to Joshua). On each jblink_orders
// insert the admin AND the customer are emailed.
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
    `JBLINK, please confirm order.\n\nOrder from ${who}.\n\n${orderText}\n\nOpen JBLINK Admin: https://evansdevhq.github.io/jblink/#/admin`);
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
      tag: `jblink-order-${r.id}`, url: "https://evansdevhq.github.io/jblink/#/admin",
      customerName: r.customer_name || "", ref } };
  }
  return null;
}

async function sendToUsers(ids: string[], payload: any, urgency: string, ttl: number, app = "sanewise") {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return { sent: 0, removed: 0 };
  const { data: subs, error } = await supabase.from("push_subscriptions")
    .select("id,endpoint,p256dh,auth,app").in("user_id", unique)
    .or(app === "jblink" ? "app.eq.jblink" : "app.eq.sanewise,app.is.null");
  if (error) throw error;
  let sent = 0, removed = 0;
  const failures: { status: number }[] = [];
  await Promise.all((subs || []).map(async (s: any) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ ...payload, timestamp: Date.now() }),
        { urgency, TTL: ttl },
      );
      sent++;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) {
        await supabase.from("push_subscriptions").delete().eq("id", s.id);
        removed++;
      } else {
        failures.push({ status: e?.statusCode || 0 });
        console.error("push failed", e?.statusCode, e?.body || e?.message);
      }
    }
  }));
  return { sent, removed, subscriptions: (subs || []).length, failures };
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
        tag: "jblink-order-test", url: "https://evansdevhq.github.io/jblink/#/admin",
      } : {
        type: "test", title: "Sanewise push test",
        body: "Closed-app notifications are working on this phone.",
        tag: "sanewise-push-test", url: "./?view=notifications", view: "notifications",
      }, "high", 300, isJblink ? "jblink" : "sanewise");
      return Response.json({ ok: true, ...result });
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
    // Repeat reminders (pg_cron every minute, same webhook auth):
    // unaccepted JBLINK orders re-alert until Accept / Attend.
    // Age <10m: every minute. 10-60m: every 5m. 60-120m: every 15m.
    if (body.reminder === true) {
      const since = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
      const { data: orders } = await supabase.from("jblink_orders")
        .select("id,order_ref,customer_name,total_text,status,created_at")
        .eq("status", "new").gte("created_at", since)
        .order("created_at", { ascending: false }).limit(10);
      const minute = new Date().getUTCMinutes();
      let reminded = 0, sentTotal = 0;
      for (const r of orders || []) {
        const ageMin = (Date.now() - new Date(r.created_at).getTime()) / 60000;
        if (ageMin < 0.75) continue; // first alert already sent by webhook
        const due = ageMin < 10 || (ageMin < 60 && minute % 5 === 0) ||
          (ageMin < 120 && minute % 15 === 0);
        if (!due) continue;
        const plan = await recipientsFor("jblink_orders", r);
        if (!plan) continue;
        plan.payload = { ...plan.payload,
          title: `Order from ${r.customer_name || "a customer"} — still waiting`,
          body: `JBLINK, please confirm order · Order ${r.order_ref || ("#" + r.id)}${r.total_text ? " · " + r.total_text : ""}. Tap to open JBLINK Admin.`,
          tag: `jblink-order-${r.id}-${Math.floor(Date.now() / 60000)}` };
        const res = await sendToUsers(plan.ids, plan.payload, "high", 3600, "jblink");
        reminded++; sentTotal += res.sent || 0;
      }
      return Response.json({ ok: true, reminder: true, orders: (orders || []).length, reminded, sent: sentTotal });
    }
    const table = String(body.table || "");
    const record = body.record || {};
    if (body.type && body.type !== "INSERT") return Response.json({ ok: true, skipped: body.type });
    const plan = await recipientsFor(table, record);
    if (!plan) return Response.json({ ok: true, skipped: table });
    const result = await sendToUsers(plan.ids, plan.payload, plan.urgency, plan.ttl, plan.app || "sanewise");
    const email = table === "jblink_orders" ? await emailJblinkOrder(record) : {};
    return Response.json({ ok: true, table, ...result, ...email });
  } catch (e: any) {
    console.error(e);
    return Response.json({ error: String(e?.message || e) }, { status: 500 });
  }
});
