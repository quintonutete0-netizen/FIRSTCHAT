const config = window.FIRSTCHAT_CONFIG || {};
const authScreen = document.getElementById("authScreen");
const appShell = document.getElementById("appShell");
const authForm = document.getElementById("authForm");
const authMessage = document.getElementById("authMessage");
const authSubmit = document.getElementById("authSubmit");
const conversationList = document.getElementById("conversationList");
const conversationEmpty = document.getElementById("conversationEmpty");
const chatName = document.getElementById("chatName");
const chatAvatar = document.getElementById("chatAvatar");
const chatStatus = document.getElementById("chatStatus");
const messageForm = document.getElementById("messageForm");
const messageInput = document.getElementById("messageInput");
const messages = document.getElementById("messages");
const searchInput = document.getElementById("searchInput");
const newChatModal = document.getElementById("newChatModal");
const contactList = document.getElementById("contactList");
const newChatSearch = document.getElementById("newChatSearch");
const toast = document.getElementById("toast");
const notificationButton = document.getElementById("notificationButton");
const callOverlay = document.getElementById("callOverlay");
const acceptCallButton = document.getElementById("acceptCallButton");
const declineCallButton = document.getElementById("declineCallButton");
const endCallButton = document.getElementById("endCallButton");
const remoteVideo = document.getElementById("remoteVideo");
const localVideo = document.getElementById("localVideo");
const remoteAudio = document.getElementById("remoteAudio");

let client = null;
let currentUser = null;
let activeConversation = null;
let activeMembers = [];
let messageChannel = null;
let inboxChannel = null;
let incomingCallChannel = null;
let callChannel = null;
let currentCall = null;
let peerConnection = null;
let localStream = null;
let incomingOffer = null;
let queuedIceCandidates = [];
let conversationOpenRequest = 0;
let replyTarget = null;
let authMode = "signin";
let toastTimer;
let callRingTimer;

function showAuthMessage(text, isError) {
  authMessage.textContent = text || "";
  authMessage.classList.toggle("is-error", Boolean(isError));
  authMessage.classList.toggle("is-success", Boolean(text) && !isError);
}

function showToast(text) {
  toast.textContent = text;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 4000);
}

function showAuth() {
  if (client && inboxChannel) client.removeChannel(inboxChannel);
  if (client && incomingCallChannel) client.removeChannel(incomingCallChannel);
  inboxChannel = null;
  incomingCallChannel = null;
  cleanupCall();
  currentUser = null;
  activeConversation = null;
  activeMembers = [];
  document.getElementById("voiceCallButton").disabled = true;
  document.getElementById("videoCallButton").disabled = true;
  authScreen.hidden = false;
  appShell.hidden = true;
  showAuthMessage("", false);
  if (messageChannel && client) client.removeChannel(messageChannel);
  messageChannel = null;
}

function setAuthMode(mode) {
  authMode = mode;
  const isSignup = mode === "signup";
  const isRecovery = mode === "recovery";
  document.getElementById("authTitle").textContent = isSignup
    ? "Create your account"
    : isRecovery ? "Choose a new password" : "Welcome back";
  document.getElementById("authDescription").textContent = isSignup
    ? "Join FIRSTCHAT and stay close to your people."
    : isRecovery ? "Use a new password to secure your account."
      : "Sign in to pick up where you left off.";
  document.getElementById("displayNameField").hidden = !isSignup;
  document.getElementById("displayNameInput").required = isSignup;
  document.getElementById("emailField").hidden = isRecovery;
  document.getElementById("emailInput").required = !isRecovery;
  document.getElementById("passwordInput").autocomplete = isSignup ? "new-password" : "current-password";
  authSubmit.textContent = isSignup ? "Create account" : isRecovery ? "Save new password" : "Sign in";
  document.getElementById("forgotPassword").hidden = isSignup || isRecovery;
  document.querySelector(".auth-switch").hidden = isRecovery;
  document.getElementById("authSwitchText").textContent = isSignup ? "Already have an account?" : "New to FIRSTCHAT?";
  document.getElementById("authModeToggle").textContent = isSignup ? "Sign in" : "Create an account";
  showAuthMessage("", false);
}

function formatTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function makeAvatar(url, name, className) {
  if (url) {
    const image = document.createElement("img");
    image.src = url;
    image.alt = "";
    image.className = className || "";
    return image;
  }
  const placeholder = document.createElement("span");
  placeholder.className = `avatar-placeholder ${className || ""}`;
  placeholder.textContent = (name || "?").trim().charAt(0).toUpperCase();
  return placeholder;
}

async function processSession(user) {
  if (!user) {
    showAuth();
    return;
  }
  if (currentUser && currentUser.id === user.id) return;
  if (currentUser && currentUser.id !== user.id) showAuth();

  currentUser = user;
  authScreen.hidden = true;
  appShell.hidden = false;
  const profileButton = document.getElementById("signOutButton");
  profileButton.replaceChildren(makeAvatar("", user.user_metadata.display_name || user.email || "U"));
  const presence = document.createElement("span");
  presence.className = "presence";
  profileButton.appendChild(presence);
  await Promise.all([
    loadConversations(),
    subscribeToInbox(),
    subscribeToIncomingCalls()
  ]);
  await ensureServiceWorker();
  await refreshNotificationButton();
  await handleNotificationRoute();
}

async function loadConversations() {
  const { data: memberships, error } = await client
    .from("conversation_members")
    .select("conversation_id, conversations!inner(id, created_at)")
    .eq("user_id", currentUser.id);

  if (error) {
    showToast(`Could not load your chats: ${error.message}`);
    return;
  }

  conversationList.querySelectorAll(".conversation").forEach((item) => item.remove());
  const ids = [...new Set((memberships || []).map((item) => item.conversation_id))];
  conversationEmpty.hidden = ids.length > 0;
  if (ids.length === 0) {
    activeConversation = null;
    document.getElementById("voiceCallButton").disabled = true;
    document.getElementById("videoCallButton").disabled = true;
    chatName.textContent = "Welcome to FIRSTCHAT";
    chatStatus.textContent = "Start a private chat with someone you know.";
    chatAvatar.hidden = true;
    messageInput.disabled = true;
    messageForm.querySelector('[type="submit"]').disabled = true;
    messages.replaceChildren();
    const empty = document.createElement("p");
    empty.className = "messages-empty";
    empty.textContent = "Your private conversations will appear here.";
    messages.appendChild(empty);
    return;
  }

  const conversations = await Promise.all(ids.map(async (id) => {
    const [membersResult, latestResult] = await Promise.all([
      client.from("conversation_members")
        .select("user_id, profiles(display_name, avatar_url)")
        .eq("conversation_id", id)
        .neq("user_id", currentUser.id),
      client.from("messages")
        .select("body, created_at")
        .eq("conversation_id", id)
        .order("created_at", { ascending: false })
        .limit(1)
    ]);
    if (membersResult.error) throw membersResult.error;
    if (latestResult.error) throw latestResult.error;
    const otherMember = membersResult.data[0];
    return {
      id,
      name: otherMember && otherMember.profiles
        ? otherMember.profiles.display_name
        : "FIRSTCHAT member",
      avatar: otherMember && otherMember.profiles ? otherMember.profiles.avatar_url : null,
      preview: latestResult.data[0] ? latestResult.data[0].body : "Say hello",
      updatedAt: latestResult.data[0] ? latestResult.data[0].created_at : null
    };
  })).catch((error) => {
    showToast(`Could not load chat details: ${error.message}`);
    return [];
  });

  conversations.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
  conversations.forEach((conversation) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = `conversation${activeConversation && activeConversation.id === conversation.id ? " active" : ""}`;
    item.dataset.conversationId = conversation.id;
    const avatarWrap = document.createElement("div");
    avatarWrap.className = "avatar-wrap";
    avatarWrap.appendChild(makeAvatar(conversation.avatar, conversation.name));
    const copy = document.createElement("div");
    copy.className = "conversation-copy";
    const top = document.createElement("div");
    top.className = "conversation-top";
    const name = document.createElement("strong");
    name.textContent = conversation.name;
    const time = document.createElement("time");
    time.textContent = conversation.updatedAt ? formatTime(conversation.updatedAt) : "";
    top.append(name, time);
    const bottom = document.createElement("div");
    bottom.className = "conversation-bottom";
    const preview = document.createElement("p");
    preview.textContent = conversation.preview;
    bottom.appendChild(preview);
    copy.append(top, bottom);
    item.append(avatarWrap, copy);
    conversationList.appendChild(item);
  });
  if (!activeConversation && conversations.length) await openConversation(conversations[0].id);
}

async function openConversation(conversationId) {
  const requestId = ++conversationOpenRequest;
  if (window.innerWidth <= 760) {
    document.querySelector(".chat-sidebar").classList.add("mobile-open");
    document.querySelector(".chat-panel").classList.add("mobile-open");
  }

  chatName.textContent = "Loading conversation...";
  chatStatus.textContent = "Loading private messages";
  chatAvatar.hidden = true;
  messageInput.disabled = true;
  messageForm.querySelector('[type="submit"]').disabled = true;
  messages.replaceChildren();
  const loading = document.createElement("p");
  loading.className = "messages-empty";
  loading.textContent = "Loading private messages...";
  messages.appendChild(loading);

  const { data: members, error } = await client
    .from("conversation_members")
    .select("user_id, profiles(display_name, avatar_url)")
    .eq("conversation_id", conversationId);
  if (requestId !== conversationOpenRequest) return;
  if (error) {
    showToast(`Could not open this chat: ${error.message}`);
    chatName.textContent = "Conversation unavailable";
    chatStatus.textContent = "Please try opening this chat again.";
    loading.textContent = "This conversation could not be opened.";
    return;
  }

  activeMembers = members || [];
  const otherMember = activeMembers.find((member) => member.user_id !== currentUser.id);
  const profile = otherMember && otherMember.profiles;
  activeConversation = {
    id: conversationId,
    name: profile ? profile.display_name : "FIRSTCHAT member",
    avatar: profile ? profile.avatar_url : null
  };
  document.getElementById("voiceCallButton").disabled = false;
  document.getElementById("videoCallButton").disabled = false;
  chatName.textContent = activeConversation.name;
  chatStatus.textContent = "Private conversation";
  chatAvatar.hidden = !activeConversation.avatar;
  if (activeConversation.avatar) chatAvatar.src = activeConversation.avatar;
  const loaded = await loadMessages(conversationId, requestId);
  if (!loaded || requestId !== conversationOpenRequest) return;
  messageInput.disabled = false;
  messageForm.querySelector('[type="submit"]').disabled = false;
  await subscribeToMessages(conversationId, requestId);
  document.querySelectorAll(".conversation").forEach((item) => {
    item.classList.toggle("active", item.dataset.conversationId === conversationId);
  });
}

function renderMessage(message) {
  if (messages.querySelector(`[data-message-id="${message.id}"]`)) return;
  messages.querySelector(".messages-empty")?.remove();
  const ownMessage = message.sender_id === currentUser.id;
  const sender = message.profiles || {};
  const row = document.createElement("div");
  row.className = `message-row ${ownMessage ? "outgoing" : "incoming"}`;
  row.dataset.messageId = message.id;
  if (!ownMessage) row.appendChild(makeAvatar(sender.avatar_url, sender.display_name, "message-avatar"));

  const stack = document.createElement("div");
  stack.className = "message-stack";
  if (message.reply_to && message.reply) {
    const quote = document.createElement("div");
    quote.className = "reply-quote";
    const label = document.createElement("span");
    label.textContent = `Reply to ${message.reply.profiles ? message.reply.profiles.display_name : "message"}`;
    const text = document.createElement("div");
    text.textContent = message.reply.body;
    quote.append(label, text);
    stack.appendChild(quote);
  }
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = message.body;
  const time = document.createElement("time");
  time.textContent = formatTime(message.created_at);
  stack.append(bubble, time);

  const actions = document.createElement("div");
  actions.className = "message-actions";
  const replyButton = document.createElement("button");
  replyButton.type = "button";
  replyButton.dataset.action = "reply";
  replyButton.setAttribute("aria-label", "Reply");
  replyButton.textContent = "↩";
  actions.appendChild(replyButton);
  stack.appendChild(actions);
  row.appendChild(stack);
  messages.appendChild(row);
}

async function loadMessages(conversationId, requestId) {
  const { data, error } = await client
    .from("messages")
    .select("id, conversation_id, sender_id, body, reply_to, created_at, profiles!messages_sender_id_fkey(display_name, avatar_url), reply:messages!messages_reply_to_fkey(id, body, profiles!messages_sender_id_fkey(display_name))")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (requestId !== conversationOpenRequest || !activeConversation || activeConversation.id !== conversationId) {
    return false;
  }
  if (error) {
    showToast(`Could not load messages: ${error.message}`);
    messages.replaceChildren();
    const failed = document.createElement("p");
    failed.className = "messages-empty";
    failed.textContent = "Your private messages could not be loaded. Please try opening this chat again.";
    messages.appendChild(failed);
    return false;
  }

  messages.replaceChildren();
  if (!data || data.length === 0) {
    const empty = document.createElement("p");
    empty.className = "messages-empty";
    empty.textContent = `This is the beginning of your conversation with ${activeConversation.name}.`;
    messages.appendChild(empty);
    return true;
  }
  data.reverse().forEach(renderMessage);
  messages.scrollTop = messages.scrollHeight;
  return true;
}

async function subscribeToMessages(conversationId, requestId) {
  if (messageChannel) {
    const previousChannel = messageChannel;
    messageChannel = null;
    await client.removeChannel(previousChannel);
  }
  if (requestId !== conversationOpenRequest || !activeConversation || activeConversation.id !== conversationId) return;
  messageChannel = client
    .channel(`conversation:${conversationId}`)
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "messages",
      filter: `conversation_id=eq.${conversationId}`
    }, async (payload) => {
    if (!activeConversation || activeConversation.id !== conversationId) return;
      const { data, error } = await client
        .from("messages")
        .select("id, conversation_id, sender_id, body, reply_to, created_at, profiles!messages_sender_id_fkey(display_name, avatar_url), reply:messages!messages_reply_to_fkey(id, body, profiles!messages_sender_id_fkey(display_name))")
        .eq("id", payload.new.id)
        .single();
      if (error) {
        showToast(`A new message arrived but could not be displayed: ${error.message}`);
        return;
      }
      if (!activeConversation || activeConversation.id !== conversationId) return;
      renderMessage(data);
      messages.scrollTop = messages.scrollHeight;
      loadConversations();
    })
    .subscribe((status) => {
      if (status === "CHANNEL_ERROR") showToast("Live updates disconnected. Refresh to reconnect.");
    });
}

async function searchPeople(query) {
  contactList.replaceChildren();
  if (!query.trim()) {
    const empty = document.createElement("p");
    empty.className = "list-empty";
    empty.textContent = "Search for a registered FIRSTCHAT user by name.";
    contactList.appendChild(empty);
    return;
  }
  const { data, error } = await client
    .from("profiles")
    .select("id, display_name, avatar_url")
    .neq("id", currentUser.id)
    .ilike("display_name", `%${query.trim()}%`)
    .limit(20);
  if (error) {
    showToast(`Could not search users: ${error.message}`);
    return;
  }
  if (!data.length) {
    const empty = document.createElement("p");
    empty.className = "list-empty";
    empty.textContent = "No matching members yet. Ask them to create a FIRSTCHAT account first.";
    contactList.appendChild(empty);
    return;
  }
  data.forEach((person) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.userId = person.id;
    button.appendChild(makeAvatar(person.avatar_url, person.display_name));
    const copy = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = person.display_name;
    const detail = document.createElement("small");
    detail.textContent = "FIRSTCHAT member";
    copy.append(name, detail);
    button.appendChild(copy);
    contactList.appendChild(button);
  });
}

async function createConversation(userId) {
  const { data, error } = await client.rpc("start_direct_conversation", { other_user_id: userId });
  if (error) {
    showToast(`Could not start chat: ${error.message}`);
    return;
  }
  newChatModal.classList.remove("open");
  newChatModal.setAttribute("aria-hidden", "true");
  await loadConversations();
  await openConversation(data);
}

function decodeVapidKey(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

async function ensureServiceWorker() {
  if (!window.isSecureContext || !("serviceWorker" in navigator)) return null;
  return navigator.serviceWorker.register("./service-worker.js");
}

async function refreshNotificationButton() {
  const supported = window.isSecureContext
    && "serviceWorker" in navigator
    && "PushManager" in window
    && "Notification" in window;
  notificationButton.disabled = !supported || !currentUser;
  if (!supported) {
    notificationButton.title = "Push notifications are not supported in this browser";
    notificationButton.setAttribute("aria-label", notificationButton.title);
    notificationButton.classList.remove("enabled");
    return;
  }

  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  const enabled = Boolean(subscription);
  notificationButton.classList.toggle("enabled", enabled);
  notificationButton.title = enabled ? "Turn off notifications" : "Enable notifications";
  notificationButton.setAttribute("aria-label", notificationButton.title);
}

async function removePushSubscription() {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  if (!subscription) return;

  const { error } = await client.from("push_subscriptions")
    .delete()
    .eq("user_id", currentUser.id)
    .eq("endpoint", subscription.endpoint);
  if (error) throw error;
  await subscription.unsubscribe();
}

async function togglePushNotifications() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    showToast("Push notifications are not supported in this browser.");
    return;
  }

  try {
    const registration = await ensureServiceWorker();
    if (!registration) {
      showToast("Push notifications require a secure HTTPS connection.");
      return;
    }
    const existing = await registration.pushManager.getSubscription();
    if (existing) {
      await removePushSubscription();
      await refreshNotificationButton();
      showToast("FIRSTCHAT notifications are turned off on this device.");
      return;
    }

    if (!config.vapidPublicKey) {
      showToast("Push notifications are not configured yet. The app owner must add the VAPID public key.");
      return;
    }
    if (Notification.permission === "denied") {
      showToast("Notifications are blocked. Allow them in your browser or phone settings.");
      return;
    }
    const permission = Notification.permission === "granted"
      ? "granted"
      : await Notification.requestPermission();
    if (permission !== "granted") {
      showToast("Allow notifications in your browser to receive FIRSTCHAT alerts.");
      return;
    }
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeVapidKey(config.vapidPublicKey)
    });
    const keys = subscription.toJSON().keys;
    if (!keys || !keys.p256dh || !keys.auth) {
      await subscription.unsubscribe();
      throw new Error("The browser did not provide push subscription keys");
    }
    const { error } = await client.from("push_subscriptions").upsert({
      user_id: currentUser.id,
      endpoint: subscription.endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth
    }, { onConflict: "endpoint" });
    if (error) {
      await subscription.unsubscribe();
      throw error;
    }
    await refreshNotificationButton();
    showToast("Notifications are on for this device.");
  } catch (error) {
    showToast(`Could not configure notifications: ${error.message}`);
  }
}

async function notifyPush(body) {
  const { error } = await client.functions.invoke("send-push", { body });
  if (error) throw error;
}

async function subscribeToInbox() {
  if (inboxChannel) {
    const previousChannel = inboxChannel;
    inboxChannel = null;
    await client.removeChannel(previousChannel);
  }
  inboxChannel = client
    .channel(`inbox:${currentUser.id}`)
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "messages"
    }, (payload) => {
      const message = payload.new;
      if (message.sender_id === currentUser.id) return;
      if (activeConversation && activeConversation.id === message.conversation_id) return;
      showToast("You have a new private message.");
      loadConversations().catch((error) => showToast(`Could not refresh chats: ${error.message}`));
    })
    .subscribe((status) => {
      if (status === "CHANNEL_ERROR") showToast("Inbox updates disconnected. Refresh to reconnect.");
    });
}

function setCallOverlayVisible(visible) {
  callOverlay.hidden = !visible;
  callOverlay.classList.toggle("open", visible);
  callOverlay.setAttribute("aria-hidden", visible ? "false" : "true");
}

function renderCallScreen(statusText, incoming) {
  if (!currentCall) return;
  document.getElementById("callTitle").textContent = currentCall.participantName || "FIRSTCHAT member";
  document.getElementById("callStatus").textContent = statusText;
  const avatar = document.getElementById("callAvatar");
  avatar.hidden = !currentCall.participantAvatar;
  if (currentCall.participantAvatar) avatar.src = currentCall.participantAvatar;
  const isVideo = currentCall.call_type === "video";
  document.getElementById("callMedia").hidden = !isVideo;
  remoteVideo.hidden = !isVideo || !remoteVideo.srcObject;
  localVideo.hidden = !isVideo || !localStream;
  acceptCallButton.hidden = !incoming;
  acceptCallButton.disabled = !incomingOffer;
  declineCallButton.hidden = !incoming;
  endCallButton.hidden = incoming;
  setCallOverlayVisible(true);
}

async function subscribeToIncomingCalls() {
  if (incomingCallChannel) {
    const previousChannel = incomingCallChannel;
    incomingCallChannel = null;
    await client.removeChannel(previousChannel);
  }
  incomingCallChannel = client
    .channel(`incoming-calls:${currentUser.id}`)
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "call_sessions",
      filter: `callee_id=eq.${currentUser.id}`
    }, (payload) => {
      showIncomingCall(payload.new).catch((error) => showToast(`Could not open incoming call: ${error.message}`));
    })
    .subscribe((status) => {
      if (status === "CHANNEL_ERROR") showToast("Incoming call alerts disconnected. Refresh to reconnect.");
    });
}

async function subscribeToCallEvents(callId) {
  if (callChannel) {
    const previousChannel = callChannel;
    callChannel = null;
    await client.removeChannel(previousChannel);
  }
  callChannel = client
    .channel(`call:${callId}`)
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "call_signals",
      filter: `call_id=eq.${callId}`
    }, (payload) => {
      handleCallSignal(payload.new).catch((error) => showToast(`Call connection error: ${error.message}`));
    })
    .on("postgres_changes", {
      event: "UPDATE",
      schema: "public",
      table: "call_sessions",
      filter: `id=eq.${callId}`
    }, (payload) => handleCallStatus(payload.new))
    .subscribe((status) => {
      if (status === "CHANNEL_ERROR") showToast("Call connection updates disconnected.");
    });
}

async function showIncomingCall(call) {
  if (!currentUser || call.callee_id !== currentUser.id || call.status !== "ringing") return;
  if (new Date(call.expires_at).getTime() <= Date.now()) {
    const { error } = await client.from("call_sessions")
      .update({ status: "missed" })
      .eq("id", call.id)
      .eq("status", "ringing");
    if (error) showToast(`Could not update the missed call: ${error.message}`);
    else showToast("This was a missed call.");
    return;
  }
  if (currentCall && currentCall.id !== call.id) {
    showToast("You already have an active call.");
    return;
  }
  const { data: caller, error } = await client.from("profiles")
    .select("display_name, avatar_url")
    .eq("id", call.caller_id)
    .single();
  if (error) throw error;

  currentCall = {
    ...call,
    participantName: caller.display_name,
    participantAvatar: caller.avatar_url
  };
  incomingOffer = null;
  queuedIceCandidates = [];
  renderCallScreen(`Incoming ${call.call_type} call`, true);
  await subscribeToCallEvents(call.id);
  const { data: signals, error: offerError } = await client.from("call_signals")
    .select("signal_type, payload")
    .eq("call_id", call.id)
    .order("created_at", { ascending: true })
    .limit(100);
  if (offerError) throw offerError;
  (signals || []).forEach((signal) => {
    if (signal.signal_type === "offer" && !incomingOffer) incomingOffer = signal.payload;
    if (signal.signal_type === "ice") queuedIceCandidates.push(signal.payload);
  });
  if (incomingOffer) {
    acceptCallButton.disabled = false;
  }
}

function createPeerConnection() {
  const iceServers = config.rtcIceServers || [{ urls: "stun:stun.l.google.com:19302" }];
  const connection = new RTCPeerConnection({ iceServers });
  peerConnection = connection;
  localStream.getTracks().forEach((track) => connection.addTrack(track, localStream));
  connection.onicecandidate = (event) => {
    if (event.candidate && currentCall && peerConnection === connection) {
      sendCallSignal("ice", event.candidate.toJSON())
        .catch((error) => showToast(`Could not send call network data: ${error.message}`));
    }
  };
  connection.ontrack = (event) => {
    if (!currentCall || peerConnection !== connection) return;
    const stream = event.streams[0] || new MediaStream([event.track]);
    if (currentCall.call_type === "video") {
      remoteVideo.srcObject = stream;
      remoteVideo.hidden = false;
      remoteVideo.play().catch((error) => showToast(`Could not play call video: ${error.message}`));
    } else {
      remoteAudio.srcObject = stream;
      remoteAudio.play().catch((error) => showToast(`Could not play call audio: ${error.message}`));
    }
  };
  connection.onconnectionstatechange = () => {
    if (peerConnection !== connection || !currentCall) return;
    if (connection.connectionState === "connected") {
      renderCallScreen("Connected", false);
    } else if (connection.connectionState === "failed") {
      renderCallScreen("Could not connect on this network. Try again on another connection.", false);
    }
  };
  localVideo.srcObject = currentCall.call_type === "video" ? localStream : null;
}

async function sendCallSignal(signalType, payload) {
  if (!currentCall) throw new Error("There is no active call");
  const { error } = await client.from("call_signals").insert({
    call_id: currentCall.id,
    sender_id: currentUser.id,
    signal_type: signalType,
    payload
  });
  if (error) throw error;
}

async function flushQueuedIceCandidates() {
  const candidates = queuedIceCandidates;
  queuedIceCandidates = [];
  for (const candidate of candidates) {
    await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
  }
}

async function handleCallSignal(signal) {
  if (!currentCall || signal.call_id !== currentCall.id || signal.sender_id === currentUser.id) return;
  if (signal.signal_type === "offer" && currentCall.callee_id === currentUser.id) {
    incomingOffer = signal.payload;
    acceptCallButton.disabled = false;
    return;
  }
  if (signal.signal_type === "answer" && peerConnection && currentCall.caller_id === currentUser.id) {
    await peerConnection.setRemoteDescription(new RTCSessionDescription(signal.payload));
    await flushQueuedIceCandidates();
    return;
  }
  if (signal.signal_type === "ice") {
    if (!peerConnection || !peerConnection.remoteDescription) {
      const alreadyQueued = queuedIceCandidates.some((candidate) =>
        JSON.stringify(candidate) === JSON.stringify(signal.payload)
      );
      if (!alreadyQueued) queuedIceCandidates.push(signal.payload);
    } else {
      await peerConnection.addIceCandidate(new RTCIceCandidate(signal.payload));
    }
    return;
  }
  if (signal.signal_type === "hangup") {
    showToast("The other person ended the call.");
    cleanupCall();
  }
}

function handleCallStatus(call) {
  if (!currentCall || call.id !== currentCall.id) return;
  currentCall.status = call.status;
  if (call.status === "accepted") {
    clearTimeout(callRingTimer);
    callRingTimer = null;
    if (call.callee_id === currentUser.id && !peerConnection) {
      showToast("This call was answered on another device.");
      cleanupCall();
      return;
    }
    renderCallScreen("Connecting...", false);
  } else if (["rejected", "cancelled", "missed", "ended"].includes(call.status)) {
    showToast(call.status === "rejected" ? "The call was declined." : "The call has ended.");
    cleanupCall();
  }
}

async function startCall(callType) {
  if (!activeConversation || currentCall) return;
  const conversation = activeConversation;
  const callee = activeMembers.find((member) => member.user_id !== currentUser.id);
  if (!callee) {
    showToast("This conversation has no other member to call.");
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.RTCPeerConnection) {
    showToast("Voice and video calls are not supported in this browser.");
    return;
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: callType === "video"
    });
    const { data: call, error } = await client.from("call_sessions").insert({
      conversation_id: conversation.id,
      caller_id: currentUser.id,
      callee_id: callee.user_id,
      call_type: callType,
      status: "ringing"
    }).select("*").single();
    if (error) throw error;

    currentCall = {
      ...call,
      participantName: callee.profiles ? callee.profiles.display_name : "FIRSTCHAT member",
      participantAvatar: callee.profiles ? callee.profiles.avatar_url : null
    };
    localStream = stream;
    queuedIceCandidates = [];
    createPeerConnection();
    renderCallScreen(`Calling ${currentCall.participantName}...`, false);
    await subscribeToCallEvents(call.id);
    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    await sendCallSignal("offer", peerConnection.localDescription.toJSON());
    notifyPush({ type: "call", callId: call.id })
      .catch((error) => showToast(`Call started, but the alert could not be sent: ${error.message}`));

    callRingTimer = setTimeout(async () => {
      if (!currentCall || currentCall.id !== call.id || currentCall.status !== "ringing") return;
      const { error: missedError } = await client.from("call_sessions")
        .update({ status: "missed" })
        .eq("id", call.id)
        .eq("status", "ringing");
      if (missedError) showToast(`Could not close the unanswered call: ${missedError.message}`);
    }, 45000);
  } catch (error) {
    if (currentCall) {
      const { error: closeError } = await client.from("call_sessions")
        .update({ status: "cancelled" })
        .eq("id", currentCall.id);
      if (closeError) showToast(`Could not close the failed call: ${closeError.message}`);
      cleanupCall();
    } else if (stream) {
      stream.getTracks().forEach((track) => track.stop());
    }
    showToast(`Could not start the call: ${error.message}`);
  }
}

async function acceptIncomingCall() {
  if (!currentCall || currentCall.callee_id !== currentUser.id || !incomingOffer) return;
  acceptCallButton.disabled = true;
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: currentCall.call_type === "video"
    });
    createPeerConnection();
    await peerConnection.setRemoteDescription(new RTCSessionDescription(incomingOffer));
    await flushQueuedIceCandidates();
    const answer = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);
    await sendCallSignal("answer", peerConnection.localDescription.toJSON());
    const { data: updatedCall, error } = await client.from("call_sessions")
      .update({ status: "accepted" })
      .eq("id", currentCall.id)
      .eq("status", "ringing")
      .select("*")
      .single();
    if (error) throw error;
    currentCall.status = updatedCall.status;
    renderCallScreen("Connecting...", false);
  } catch (error) {
    showToast(`Could not answer the call: ${error.message}`);
    if (peerConnection) peerConnection.close();
    if (localStream) localStream.getTracks().forEach((track) => track.stop());
    peerConnection = null;
    localStream = null;
    localVideo.srcObject = null;
    if (currentCall) {
      const { data: signals, error: signalsError } = await client.from("call_signals")
        .select("payload")
        .eq("call_id", currentCall.id)
        .eq("sender_id", currentCall.caller_id)
        .eq("signal_type", "ice")
        .order("created_at", { ascending: true })
        .limit(100);
      if (signalsError) showToast(`Could not restore call network data: ${signalsError.message}`);
      else queuedIceCandidates = (signals || []).map((signal) => signal.payload);
    }
    acceptCallButton.disabled = false;
  }
}

function cleanupCall() {
  clearTimeout(callRingTimer);
  callRingTimer = null;
  if (peerConnection) peerConnection.close();
  if (localStream) localStream.getTracks().forEach((track) => track.stop());
  if (callChannel && client) client.removeChannel(callChannel);
  peerConnection = null;
  localStream = null;
  callChannel = null;
  currentCall = null;
  incomingOffer = null;
  queuedIceCandidates = [];
  localVideo.srcObject = null;
  remoteVideo.srcObject = null;
  remoteAudio.srcObject = null;
  setCallOverlayVisible(false);
}

async function finishCall(decline) {
  if (!currentCall) return;
  const call = currentCall;
  const wasRinging = call.status === "ringing";
  if (!decline && !wasRinging) {
    try {
      await sendCallSignal("hangup", {});
    } catch (error) {
      showToast(`Could not notify the other caller: ${error.message}`);
    }
  }
  const status = wasRinging
    ? decline ? "rejected" : call.caller_id === currentUser.id ? "cancelled" : "rejected"
    : "ended";
  const { error } = await client.from("call_sessions")
    .update({ status })
    .eq("id", call.id);
  if (error) showToast(`Could not update call status: ${error.message}`);
  cleanupCall();
}

async function handleNotificationRoute() {
  const params = new URLSearchParams(window.location.search);
  const callId = params.get("call");
  const conversationId = params.get("conversation");
  if (!callId && !conversationId) return;

  if (conversationId && conversationList.querySelector(`[data-conversation-id="${conversationId}"]`)) {
    await openConversation(conversationId);
  }
  if (callId) {
    const { data: call, error } = await client.from("call_sessions")
      .select("*")
      .eq("id", callId)
      .maybeSingle();
    if (error) {
      showToast(`Could not open call: ${error.message}`);
    } else if (call && call.callee_id === currentUser.id && call.status === "ringing") {
      await showIncomingCall(call);
    } else if (call && call.status !== "ringing" && call.status !== "accepted") {
      showToast("This call is no longer available.");
    }
  }
  window.history.replaceState({}, "", window.location.pathname);
}

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!client) return;
  authSubmit.disabled = true;
  showAuthMessage("", false);
  const email = document.getElementById("emailInput").value.trim().toLowerCase();
  const password = document.getElementById("passwordInput").value;

  try {
    if (authMode === "recovery") {
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
      await client.auth.signOut();
      setAuthMode("signin");
      showAuthMessage("Password updated. Sign in with your new password.", false);
    } else if (authMode === "signup") {
      const displayName = document.getElementById("displayNameInput").value.trim();
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: { data: { display_name: displayName } }
      });
      if (error) throw error;
      if (!data.session) {
        showAuthMessage("Check your email to verify your account, then sign in.", false);
      } else {
        showAuthMessage("Account created. Welcome to FIRSTCHAT!", false);
      }
    } else {
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  } catch (error) {
    showAuthMessage(error.message || "Authentication failed. Please try again.", true);
  } finally {
    authSubmit.disabled = false;
  }
});

document.getElementById("authModeToggle").addEventListener("click", () => {
  setAuthMode(authMode === "signin" ? "signup" : "signin");
});

document.getElementById("forgotPassword").addEventListener("click", async () => {
  if (!client) return;
  const email = document.getElementById("emailInput").value.trim().toLowerCase();
  if (!email) {
    showAuthMessage("Enter your email address first, then choose Forgot password.", true);
    return;
  }
  const { error } = await client.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin + window.location.pathname
  });
  showAuthMessage(error ? error.message : "If that account exists, a password reset email is on its way.", Boolean(error));
});

document.getElementById("signOutButton").addEventListener("click", async () => {
  try {
    await removePushSubscription();
  } catch (error) {
    showToast(`Could not remove this device's notification subscription: ${error.message}`);
    return;
  }
  const { error } = await client.auth.signOut();
  if (error) showToast(`Could not sign out: ${error.message}`);
});
notificationButton.addEventListener("click", () => {
  togglePushNotifications();
});
document.getElementById("voiceCallButton").addEventListener("click", () => {
  startCall("voice");
});
document.getElementById("videoCallButton").addEventListener("click", () => {
  startCall("video");
});
acceptCallButton.addEventListener("click", () => {
  acceptIncomingCall();
});
declineCallButton.addEventListener("click", () => {
  finishCall(true);
});
endCallButton.addEventListener("click", () => {
  finishCall(false);
});

document.getElementById("composeButton").addEventListener("click", () => {
  newChatModal.classList.add("open");
  newChatModal.setAttribute("aria-hidden", "false");
  newChatSearch.value = "";
  searchPeople("");
  newChatSearch.focus();
});
document.getElementById("peopleButton").addEventListener("click", () => {
  document.getElementById("composeButton").click();
});
newChatModal.querySelector("[data-close-modal]").addEventListener("click", () => {
  newChatModal.classList.remove("open");
  newChatModal.setAttribute("aria-hidden", "true");
});
newChatModal.addEventListener("click", (event) => {
  if (event.target === newChatModal) {
    newChatModal.classList.remove("open");
    newChatModal.setAttribute("aria-hidden", "true");
  }
});
let searchTimer;
newChatSearch.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => searchPeople(newChatSearch.value), 250);
});
contactList.addEventListener("click", (event) => {
  const person = event.target.closest("[data-user-id]");
  if (person) createConversation(person.dataset.userId);
});
conversationList.addEventListener("click", (event) => {
  const item = event.target.closest(".conversation");
  if (!item) return;
  openConversation(item.dataset.conversationId);
});

messageForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const body = messageInput.value.trim();
  if (!body || !activeConversation) return;
  const submitButton = messageForm.querySelector('[type="submit"]');
  submitButton.disabled = true;
  const { data, error } = await client.from("messages").insert({
    conversation_id: activeConversation.id,
    sender_id: currentUser.id,
    body,
    reply_to: replyTarget ? replyTarget.id : null
  }).select("id").single();
  submitButton.disabled = false;
  if (error) {
    showToast(`Message could not be sent: ${error.message}`);
    return;
  }
  notifyPush({ type: "message", messageId: data.id })
    .catch((pushError) => showToast(`Message sent, but its alert could not be sent: ${pushError.message}`));
  messageInput.value = "";
  replyTarget = null;
  document.getElementById("replyPreview").hidden = true;
  const { data: sentMessage, error: fetchError } = await client
    .from("messages")
    .select("id, conversation_id, sender_id, body, reply_to, created_at, profiles!messages_sender_id_fkey(display_name, avatar_url), reply:messages!messages_reply_to_fkey(id, body, profiles!messages_sender_id_fkey(display_name))")
    .eq("id", data.id)
    .single();
  if (fetchError) showToast(`Message sent, but could not be displayed: ${fetchError.message}`);
  else renderMessage(sentMessage);
  messages.scrollTop = messages.scrollHeight;
  loadConversations();
});

messages.addEventListener("click", (event) => {
  const button = event.target.closest('[data-action="reply"]');
  if (!button) return;
  const row = button.closest(".message-row");
  replyTarget = {
    id: row.dataset.messageId,
    body: row.querySelector(".bubble").textContent
  };
  document.getElementById("replyText").textContent = replyTarget.body;
  document.getElementById("replyPreview").hidden = false;
  messageInput.focus();
});
document.getElementById("cancelReply").addEventListener("click", () => {
  replyTarget = null;
  document.getElementById("replyPreview").hidden = true;
});

searchInput.addEventListener("input", () => {
  const query = searchInput.value.trim().toLowerCase();
  conversationList.querySelectorAll(".conversation").forEach((item) => {
    item.hidden = !item.textContent.toLowerCase().includes(query);
  });
});
document.getElementById("themeButton").addEventListener("click", () => {
  document.body.classList.toggle("dark");
  document.getElementById("themeButton").textContent = document.body.classList.contains("dark") ? "☀" : "☾";
});
const emojiPicker = document.getElementById("emojiPicker");
document.querySelector(".emoji-button").addEventListener("click", () => {
  emojiPicker.classList.toggle("open");
  emojiPicker.setAttribute("aria-hidden", emojiPicker.classList.contains("open") ? "false" : "true");
});
emojiPicker.addEventListener("click", (event) => {
  if (!event.target.matches("button")) return;
  messageInput.value += event.target.textContent;
  emojiPicker.classList.remove("open");
  messageInput.focus();
});
document.getElementById("mobileBack").addEventListener("click", () => {
  conversationOpenRequest += 1;
  document.querySelector(".chat-sidebar").classList.remove("mobile-open");
  document.querySelector(".chat-panel").classList.remove("mobile-open");
});

if (window.supabase && config.url && config.publishableKey) {
  try {
    client = window.supabase.createClient(config.url, config.publishableKey);
    client.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        setAuthMode("recovery");
        authScreen.hidden = false;
        appShell.hidden = true;
        return;
      }
      if (event === "SIGNED_OUT" && authMode === "recovery") return;
      setTimeout(() => {
        processSession(session ? session.user : null)
          .catch((error) => showToast(`Could not load your account: ${error.message}`));
      }, 0);
    });
    client.auth.getSession().then(({ data, error }) => {
      if (error) {
        showAuthMessage(`Could not restore your sign-in: ${error.message}`, true);
        return;
      }
      return processSession(data.session ? data.session.user : null);
    }).catch((error) => showAuthMessage(error.message, true));
  } catch (error) {
    document.getElementById("setupMessage").hidden = false;
    authSubmit.disabled = true;
    document.getElementById("authModeToggle").disabled = true;
    document.getElementById("forgotPassword").disabled = true;
    showAuthMessage(`Supabase configuration is invalid: ${error.message}`, true);
  }
} else {
  document.getElementById("setupMessage").hidden = false;
  authSubmit.disabled = true;
  document.getElementById("authModeToggle").disabled = true;
  document.getElementById("forgotPassword").disabled = true;
  showAuthMessage(
    window.supabase
      ? "FIRSTCHAT needs its Supabase project URL and publishable key before accounts can be enabled."
      : "The authentication library could not be loaded. Check your connection and refresh.",
    true
  );
}
