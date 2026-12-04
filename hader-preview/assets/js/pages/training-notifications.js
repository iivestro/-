"use strict";
async function showTrainingNotifications() {
    const status = document.getElementById("status");
    const db = window.supabase.createClient(HADER_SUPABASE_CONFIG.url, HADER_SUPABASE_CONFIG.publishableKey);
    const { data, error } = await db.auth.getSession();
    if (error)
        throw error;
    if (!data.session) {
        status.textContent = "سجّل الدخول من بوابتك لعرض تنبيهاتك.";
        return;
    }
    const result = await db
        .from("notifications")
        .select("title,message")
        .eq("user_id", data.session.user.id)
        .order("created_at", { ascending: false })
        .limit(25);
    if (result.error)
        throw result.error;
    for (const item of result.data) {
        const row = document.createElement("li");
        row.textContent = [item.title, item.message].filter(Boolean).join(" — ");
        document.getElementById("list").append(row);
    }
    status.textContent = result.data.length ? "" : "ليس لديك تنبيهات.";
}
showTrainingNotifications().catch(() => {
    document.getElementById("status").textContent = "تعذّر تحميل التنبيهات.";
});
