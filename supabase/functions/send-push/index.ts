import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const appUrl = "https://firstchat101.github.io/FIRSTCHAT/";
const corsHeaders = {
  "Access-Control-Allow-Origin": appUrl.slice(0, -1),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
};

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return respond(405, { error: "Method not allowed" });
  }
  if (request.headers.get("origin") !== appUrl.slice(0, -1)) {
    return respond(403, { error: "Origin is not allowed" });
  }

  const authorization = request.headers.get("authorization");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!authorization || !supabaseUrl || !anonKey || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey) {
    return respond(500, { error: "Push notifications are not configured" });
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data: userResult, error: authError } = await authClient.auth.getUser();
  if (authError || !userResult.user) {
    return respond(401, { error: "A valid FIRSTCHAT session is required" });
  }

  let input: { type?: string; messageId?: string; callId?: string };
  try {
    input = await request.json();
  } catch {
    return respond(400, { error: "Invalid request body" });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  let recipientId: string;
  let url: URL;
  let title: string;
  let body: string;
  let tag: string;

  if (input.type === "message" && input.messageId) {
    const { data: message, error: messageError } = await admin
      .from("messages")
      .select("id, sender_id, conversation_id")
      .eq("id", input.messageId)
      .maybeSingle();
    if (messageError) return respond(500, { error: "Could not verify the message" });
    if (!message || message.sender_id !== userResult.user.id) {
      return respond(403, { error: "Message is not owned by the signed-in user" });
    }
    const { data: members, error: membersError } = await admin
      .from("conversation_members")
      .select("user_id")
      .eq("conversation_id", message.conversation_id);
    if (membersError) return respond(500, { error: "Could not verify conversation members" });
    const recipients = (members || []).filter((member) => member.user_id !== userResult.user.id);
    if (recipients.length !== 1) return respond(400, { error: "Only direct conversations can be notified" });
    recipientId = recipients[0].user_id;
    url = new URL(appUrl);
    url.searchParams.set("conversation", message.conversation_id);
    title = "FIRSTCHAT message";
    body = "You have a new private message.";
    tag = `message-${message.conversation_id}`;
  } else if (input.type === "call" && input.callId) {
    const { data: call, error: callError } = await admin
      .from("call_sessions")
      .select("id, caller_id, callee_id, call_type, status, expires_at")
      .eq("id", input.callId)
      .maybeSingle();
    if (callError) return respond(500, { error: "Could not verify the call" });
    if (!call || call.caller_id !== userResult.user.id || call.status !== "ringing"
      || new Date(call.expires_at).getTime() <= Date.now()) {
      return respond(403, { error: "Call is not owned by the signed-in user or is no longer ringing" });
    }
    recipientId = call.callee_id;
    url = new URL(appUrl);
    url.searchParams.set("call", call.id);
    title = call.call_type === "video" ? "Incoming FIRSTCHAT video call" : "Incoming FIRSTCHAT voice call";
    body = "Open FIRSTCHAT to answer.";
    tag = `call-${call.id}`;
  } else {
    return respond(400, { error: "Unsupported notification request" });
  }

  const { data: subscriptions, error: subscriptionsError } = await admin
    .from("push_subscriptions")
    .select("endpoint, p256dh, auth")
    .eq("user_id", recipientId);
  if (subscriptionsError) return respond(500, { error: "Could not load notification destinations" });
  if (!subscriptions || subscriptions.length === 0) {
    return respond(200, { sent: 0 });
  }

  webpush.setVapidDetails("https://firstchat101.github.io", vapidPublicKey, vapidPrivateKey);
  const payload = JSON.stringify({ title, body, tag, url: url.href });
  const results = await Promise.all(subscriptions.map(async (subscription) => {
    try {
      await webpush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth }
      }, payload);
      return true;
    } catch (error) {
      const statusCode = Number((error as { statusCode?: number }).statusCode);
      if (statusCode === 404 || statusCode === 410) {
        const { error: deleteError } = await admin
          .from("push_subscriptions")
          .delete()
          .eq("endpoint", subscription.endpoint);
        if (deleteError) console.error("Could not remove expired push subscription.", deleteError);
        return false;
      }
      console.error("Could not deliver a FIRSTCHAT push notification.", error);
      return false;
    }
  }));
  const sent = results.filter(Boolean).length;
  if (sent === 0) return respond(502, { error: "No notification destinations accepted the push" });
  return respond(200, { sent });
});
