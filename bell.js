"use strict";
(() => {
    const link = document.createElement("a");
    link.href = "./notifications.html";
    link.textContent = "🔔 التنبيهات";
    link.style.cssText =
        "display:inline-flex;align-items:center;gap:.3em;white-space:nowrap;padding:.45em .75em;border-radius:1em;background:#e7f5f4;color:#075c60;font:600 14px/1.5 system-ui;text-decoration:none";
    const bar = document.querySelector("header") ||
        document.querySelector("main") ||
        document.body;
    bar.prepend(link);
    if (typeof db === "undefined" || !db.auth)
        return;
    let epoch = 0;
    async function refresh() {
        const id = ++epoch;
        const { data: { session }, } = await db.auth.getSession();
        if (id !== epoch)
            return;
        link.textContent = "🔔 التنبيهات";
        if (!session)
            return;
        const { count, error } = await db
            .from("notifications")
            .select("id", { count: "exact", head: true })
            .eq("user_id", session.user.id)
            .eq("is_read", false);
        if (!error && count && id === epoch)
            link.textContent += " (" + count + ")";
    }
    db.auth.onAuthStateChange(() => {
        setTimeout(() => refresh().catch(() => { }), 0);
    });
    window.addEventListener("pageshow", () => refresh().catch(() => { }));
    setInterval(() => {
        if (!document.hidden)
            refresh().catch(() => { });
    }, 60000);
})();
