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

let client = null;
let currentUser = null;
let activeConversation = null;
let activeMembers = [];
let messageChannel = null; let conversationOpenRequest = 0;
let replyTarget = null;
let authMode = "signin";
let toastTimer;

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
  currentUser = null;
  activeConversation = null;
  activeMembers = [];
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

  currentUser = user;
  authScreen.hidden = true;
  appShell.hidden = false;
  const profileButton = document.getElementById("signOutButton");
  profileButton.replaceChildren(makeAvatar("", user.user_metadata.display_name || user.email || "U"));
  const presence = document.createElement("span");
  presence.className = "presence";
  profileButton.appendChild(presence);
  await loadConversations();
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

async function openConversation(conversationId) { const requestId = ++conversationOpenRequest; if (window.innerWidth <= 760) { document.querySelector('.chat-sidebar').classList.add('mobile-open'); document.querySelector('.chat-panel').classList.add('mobile-open'); } messageInput.disabled = true; messageForm.querySelector('[type="submit"]').disabled = true; messages.replaceChildren(); const loading = document.createElement('p'); loading.className = 'messages-empty'; loading.textContent = 'Loading private messages...'; messages.appendChild(loading);
  const { data: members, error } = await client
    .from("conversation_members")
    .select("user_id, profiles(display_name, avatar_url)")
    .eq("conversation_id", conversationId); if (requestId !== conversationOpenRequest) return;
  if (error) {
    showToast(`Could not open this chat: ${error.message}`); loading.textContent = "This conversation could not be opened.";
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
  chatName.textContent = activeConversation.name;
  chatStatus.textContent = "Private conversation";
  chatAvatar.hidden = !activeConversation.avatar;
  if (activeConversation.avatar) chatAvatar.src = activeConversation.avatar;
  messageInput.disabled = true;
  messageForm.querySelector('[type="submit"]').disabled = true;
  const loaded = await loadMessages(conversationId, requestId); if (loaded === false || requestId !== conversationOpenRequest) return; messageInput.disabled = false; messageForm.querySelector("button[type=submit]").disabled = false;
  await subscribeToMessages(conversationId, requestId);
  document.querySelectorAll(".conversation").forEach((item) => {
    item.classList.toggle("active", item.dataset.conversationId === conversationId);
  });
}

function renderMessage(message) { if (messages.querySelector(".messages-empty")) messages.querySelector(".messages-empty").remove();
  if (messages.querySelector(`[data-message-id="${message.id}"]`)) return;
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
    .limit(200); if (requestId !== conversationOpenRequest || !activeConversation || activeConversation.id !== conversationId) return false;
  if (error) {
    showToast(`Could not load messages: ${error.message}`); messages.querySelector(".messages-empty").textContent = "Could not load your private messages. Please try again."; return false;
    return;
  }

  messages.replaceChildren();
  if (!data || data.length === 0) {
    const empty = document.createElement("p");
    empty.className = "messages-empty";
    empty.textContent = `This is the beginning of your conversation with ${activeConversation.name}.`;
    messages.appendChild(empty);
    return;
  }
  data.reverse().forEach(renderMessage);
  messages.scrollTop = messages.scrollHeight;
}

async function subscribeToMessages(conversationId, requestId) {
  if (messageChannel) { await client.removeChannel(messageChannel); messageChannel = null; } if (requestId !== conversationOpenRequest || !activeConversation || activeConversation.id !== conversationId) return;
  messageChannel = client
    .channel(`conversation:${conversationId}`)
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "messages",
      filter: `conversation_id=eq.${conversationId}`
    }, async (payload) => { if (!activeConversation || activeConversation.id !== conversationId) return;
      const { data, error } = await client
        .from("messages")
        .select("id, conversation_id, sender_id, body, reply_to, created_at, profiles!messages_sender_id_fkey(display_name, avatar_url), reply:messages!messages_reply_to_fkey(id, body, profiles!messages_sender_id_fkey(display_name))")
        .eq("id", payload.new.id)
        .single();
      if (error) {
        showToast(`A new message arrived but could not be displayed: ${error.message}`);
        return;
      }
      if (!activeConversation || activeConversation.id !== conversationId) return; renderMessage(data);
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
  const { error } = await client.auth.signOut();
  if (error) showToast(`Could not sign out: ${error.message}`);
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
  if (window.innerWidth <= 760) {
    document.querySelector(".chat-sidebar").classList.add("mobile-open");
    document.querySelector(".chat-panel").classList.add("mobile-open");
  }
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
