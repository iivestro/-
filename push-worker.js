self.addEventListener("push", event => {
  let tag = "balsam";
  try { tag += "-" + event.data.json().notice; } catch {}
  event.waitUntil(self.registration.showNotification("بلسم", {
    body: "لديك تنبيه جديد. افتح حسابك للاطلاع عليه.",
    icon: "./app-icons/balsam-192.png", tag, lang: "ar", dir: "rtl"
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const inbox = new URL("./notifications.html", self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await clients.matchAll({type:"window", includeUncontrolled:true});
    const existing = windows.find(client => client.url === inbox);
    if (existing) await existing.focus();
    else await clients.openWindow(inbox);
  })());
});
