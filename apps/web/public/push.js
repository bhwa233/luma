self.addEventListener("push", (event) => {
  const { title, tag } = event.data.json();
  event.waitUntil(
    self.registration.showNotification("Luma", { body: title, tag }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/#/inbox"));
});
