"use strict";
const worker = self;
worker.addEventListener("push", (event) => {
    let tag = "balsam";
    try {
        if (event.data)
            tag += "-" + event.data.json().notice;
    }
    catch { }
    event.waitUntil(worker.registration.showNotification("حاضر", {
        body: "لديك تنبيه جديد. افتح حسابك للاطلاع عليه.",
        icon: "./app-icons/balsam-192.png",
        tag,
        lang: "ar",
        dir: "rtl",
    }));
});
worker.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const inbox = new URL("./notifications.html", worker.registration.scope).href;
    event.waitUntil((async () => {
        const windows = await worker.clients.matchAll({
            type: "window",
            includeUncontrolled: true,
        });
        const existing = windows.find((client) => client.url === inbox);
        if (existing)
            await existing.focus();
        else
            await worker.clients.openWindow(inbox);
    })());
});
