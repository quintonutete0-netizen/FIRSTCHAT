const conversations = {
  maya: {
    name: "Maya Johnson",
    avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=160&q=80"
  },
  alex: {
    name: "Alex Morgan",
    avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=160&q=80"
  },
  sophia: {
    name: "Sophia Chen",
    avatar: "https://images.unsplash.com/photo-1531123897727-8f129e1688ce?auto=format&fit=crop&w=160&q=80"
  },
  studio: {
    name: "Design Crew",
    avatar: ""
  },
  noah: {
    name: "Noah Williams",
    avatar: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=160&q=80"
  }
};

const conversationList = document.getElementById("conversationList");
const chatName = document.getElementById("chatName");
const chatAvatar = document.getElementById("chatAvatar");
const messageForm = document.getElementById("messageForm");
const messageInput = document.getElementById("messageInput");
const messages = document.getElementById("messages");
const searchInput = document.getElementById("searchInput");
const storyModal = document.getElementById("storyModal");
let replyText = "";

function prepareMessageActions() {
  document.querySelectorAll(".message-stack").forEach((stack) => {
    if (stack.querySelector(".message-actions")) return;

    const actions = document.createElement("div");
    actions.className = "message-actions";
    actions.innerHTML = '<button type="button" data-action="reply" aria-label="Reply">↩</button><button type="button" data-action="react" aria-label="React">♡</button>';
    stack.appendChild(actions);

    const reaction = document.createElement("button");
    reaction.type = "button";
    reaction.className = "reaction";
    reaction.textContent = "❤️";
    stack.appendChild(reaction);
  });
}

prepareMessageActions();

conversationList.addEventListener("click", (event) => {
  const item = event.target.closest(".conversation");
  if (!item) return;

  document.querySelectorAll(".conversation").forEach((conversation) => conversation.classList.remove("active"));
  item.classList.add("active");

  const conversation = conversations[item.dataset.conversation];
  chatName.textContent = conversation.name;
  if (conversation.avatar) chatAvatar.src = conversation.avatar;
});

messageForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = messageInput.value.trim();
  if (!text) return;

  const row = document.createElement("div");
  row.className = "message-row outgoing";
  row.innerHTML = `
    <div class="message-stack">
      ${replyText ? `<div class="reply-quote"><span>Reply</span>${replyText}</div>` : ""}
      <div class="bubble"></div>
      <time>Now <span>✓✓</span></time>
    </div>`;
  row.querySelector(".bubble").textContent = text;
  messages.appendChild(row);
  messageInput.value = "";
  replyText = "";
  document.getElementById("replyPreview").hidden = true;
  prepareMessageActions();
  messages.scrollTop = messages.scrollHeight;
});

messages.addEventListener("click", (event) => {
  const action = event.target.closest("[data-action]");
  if (!action) return;
  const stack = action.closest(".message-stack");
  const bubble = stack.querySelector(".bubble");
  if (action.dataset.action === "reply") {
    replyText = bubble.textContent.trim();
    document.getElementById("replyText").textContent = replyText;
    document.getElementById("replyPreview").hidden = false;
    messageInput.focus();
  }
  if (action.dataset.action === "react") {
    stack.querySelector(".reaction").classList.toggle("visible");
  }
});

document.getElementById("cancelReply").addEventListener("click", () => {
  replyText = "";
  document.getElementById("replyPreview").hidden = true;
});

searchInput.addEventListener("input", () => {
  const query = searchInput.value.trim().toLowerCase();
  document.querySelectorAll(".conversation").forEach((conversation) => {
    conversation.style.display = conversation.textContent.toLowerCase().includes(query) ? "" : "none";
  });
});

document.querySelectorAll(".story").forEach((story) => {
  story.addEventListener("click", () => {
    const image = story.querySelector("img");
    document.getElementById("storyName").textContent = story.dataset.name;
    document.getElementById("storyImage").src = image ? image.src : "";
    const card = document.querySelector(".story-card");
    if (image) card.style.backgroundImage = `linear-gradient(160deg, rgba(167,202,185,.2), rgba(87,124,105,.45)), url("${image.src}")`;
    storyModal.classList.add("open");
    storyModal.setAttribute("aria-hidden", "false");
  });
});

document.querySelector(".story-close").addEventListener("click", () => {
  storyModal.classList.remove("open");
  storyModal.setAttribute("aria-hidden", "true");
});

storyModal.addEventListener("click", (event) => {
  if (event.target === storyModal) {
    storyModal.classList.remove("open");
    storyModal.setAttribute("aria-hidden", "true");
  }
});

document.getElementById("themeButton").addEventListener("click", () => {
  document.body.classList.toggle("dark");
  document.getElementById("themeButton").textContent = document.body.classList.contains("dark") ? "☀" : "☾";
});

const emojiButton = document.querySelector(".emoji-button");
const emojiPicker = document.getElementById("emojiPicker");
emojiButton.addEventListener("click", () => {
  emojiPicker.classList.toggle("open");
  emojiPicker.setAttribute("aria-hidden", emojiPicker.classList.contains("open") ? "false" : "true");
});
emojiPicker.addEventListener("click", (event) => {
  if (!event.target.matches("button")) return;
  messageInput.value += event.target.textContent;
  emojiPicker.classList.remove("open");
  messageInput.focus();
});

const newChatModal = document.getElementById("newChatModal");
document.getElementById("composeButton").addEventListener("click", () => {
  newChatModal.classList.add("open");
  newChatModal.setAttribute("aria-hidden", "false");
  document.getElementById("newChatSearch").focus();
});
newChatModal.querySelector("[data-close-modal]").addEventListener("click", () => {
  newChatModal.classList.remove("open");
  newChatModal.setAttribute("aria-hidden", "true");
});
newChatModal.addEventListener("click", (event) => {
  if (event.target === newChatModal) newChatModal.classList.remove("open");
});
document.getElementById("newChatSearch").addEventListener("input", (event) => {
  const query = event.target.value.toLowerCase();
  document.querySelectorAll(".contact-list button").forEach((contact) => {
    contact.style.display = contact.textContent.toLowerCase().includes(query) ? "" : "none";
  });
});
document.querySelectorAll(".contact-list button").forEach((contact) => {
  contact.addEventListener("click", () => {
    chatName.textContent = contact.dataset.contact;
    chatAvatar.src = contact.querySelector("img").src;
    newChatModal.classList.remove("open");
  });
});

const callOverlay = document.getElementById("callOverlay");
document.querySelectorAll(".call-button").forEach((button) => {
  button.addEventListener("click", () => {
    document.getElementById("callName").textContent = chatName.textContent;
    document.getElementById("callAvatar").src = chatAvatar.src;
    document.getElementById("callStatus").textContent =
      button.dataset.call === "video" ? `Starting video call with ${chatName.textContent}...` : `Calling ${chatName.textContent}...`;
    callOverlay.classList.add("open");
    callOverlay.setAttribute("aria-hidden", "false");
  });
});
document.getElementById("hangupButton").addEventListener("click", () => {
  callOverlay.classList.remove("open");
  callOverlay.setAttribute("aria-hidden", "true");
});

document.querySelectorAll(".conversation").forEach((item) => {
  item.addEventListener("click", () => {
    if (window.innerWidth <= 760) {
      document.querySelector(".chat-sidebar").classList.add("mobile-open");
      document.querySelector(".chat-panel").classList.add("mobile-open");
    }
  });
});
document.getElementById("mobileBack").addEventListener("click", () => {
  document.querySelector(".chat-sidebar").classList.remove("mobile-open");
  document.querySelector(".chat-panel").classList.remove("mobile-open");
});
