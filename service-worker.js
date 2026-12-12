self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch (error) {
    console.error("Could not read FIRSTCHAT push notification.", error);
    return;
  }

  const title = payload.title || "FIRSTCHAT";
  const options = {
    body: payload.body || "You have a new FIRSTCHAT notification.",
    icon: new URL("icons/firstchat-192.png", self.registration.scope).href,
    badge: new URL("icons/firstchat-192.png", self.registration.scope).href,
    tag: payload.tag || "firstchat",
    data: { url: payload.url || self.registration.scope }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data.url || self.registration.scope);
  const scope = new URL(self.registration.scope);
  if (target.origin !== scope.origin || !target.pathname.startsWith(scope.pathname)) {
    target.href = scope.href;
  }

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      for (const windowClient of windows) {
        if (new URL(windowClient.url).origin === target.origin) {
          const focusedClient = await windowClient.navigate(target.href);
          return focusedClient ? focusedClient.focus() : windowClient.focus();
        }
      }
      return self.clients.openWindow(target.href);
    })
  );
});
