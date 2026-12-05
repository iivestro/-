"use strict";
function portalErrorMessage(reason) {
    return typeof reason === "object" && reason !== null && "message" in reason
        ? String(reason.message)
        : "";
}
"use strict";
// إعدادات المشروع
const INDEPENDENT = document.documentElement.dataset.haderEngine === "django";
const LEGACY_CONFIG = INDEPENDENT ? undefined : HADER_SUPABASE_CONFIG;
const NATIVE_EMERGENCY = INDEPENDENT || LEGACY_CONFIG?.nativeEmergency === true;
const API = (NATIVE_EMERGENCY ? location.origin : LEGACY_CONFIG?.url) + "/functions/v1/emergency-chat";
const CHAT_STORAGE_KEY = NATIVE_EMERGENCY ? "hader_native_guest_chat" : "patient_emergency_chat";
const $ = (id) => document.getElementById(id);
// بيانات المحادثة الحالية
let chatId = null;
let accessToken = null;
let pollHandle = null;
let lastRendered = "";
// عرض التنبيهات
function showNotice(message, type = "error") {
    const box = $("notice");
    box.textContent = message;
    box.className = "notice " + type;
}
function clearNotice() {
    $("notice").textContent = "";
    $("notice").className = "notice";
}
async function api(payload) {
    if (NATIVE_EMERGENCY && location.protocol !== "https:")
        throw new Error("الاتصال الآمن مطلوب.");
    const response = await fetch(API, {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(30000),
        headers: {
            "Content-Type": "application/json",
            ...(!NATIVE_EMERGENCY && LEGACY_CONFIG ? {
                apikey: LEGACY_CONFIG.publishableKey,
                Authorization: "Bearer " + LEGACY_CONFIG.publishableKey,
            } : {}),
        },
        body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({
        error: "تعذر قراءة استجابة الخادم",
    }));
    if (!response.ok) {
        throw new Error(data.error || "تعذر تنفيذ الطلب");
    }
    return data;
}
// إظهار واجهة المحادثة
function showChat(chat) {
    $("startArea").style.display = "none";
    $("chatArea").style.display = "block";
    $("chatTitle").textContent = "محادثة " + chat.visitor_name;
    clearNotice();
}
// عرض الرسائل
function renderMessages(messages) {
    const signature = messages.map((m) => m.id).join("|");
    if (signature === lastRendered)
        return;
    lastRendered = signature;
    const box = $("messages");
    box.replaceChildren();
    messages.forEach((message) => {
        const item = document.createElement("div");
        item.className =
            "msg " + (message.sender_type === "doctor" ? "doctor" : "visitor");
        const meta = document.createElement("div");
        meta.className = "meta";
        meta.textContent =
            (message.sender_type === "doctor" ? "طبيب الطوارئ" : "أنت") +
                " • " +
                new Date(message.created_at).toLocaleTimeString("ar-IQ", {
                    hour: "2-digit",
                    minute: "2-digit",
                });
        const content = document.createElement("div");
        content.textContent = message.message;
        item.append(meta, content);
        box.append(item);
    });
    box.scrollTop = box.scrollHeight;
}
// تحميل الرسائل
async function refreshMessages() {
    if (!chatId || !accessToken)
        return;
    try {
        const data = await api({
            action: "visitor_get",
            chat_id: chatId,
            access_token: accessToken,
        });
        renderMessages(data.messages || []);
    }
    catch (error) {
        showNotice(portalErrorMessage(error));
        stopPolling();
    }
}
// تحديث الرسائل تلقائياً
function startPolling() {
    stopPolling();
    void refreshMessages();
    pollHandle = setInterval(refreshMessages, 3500);
}
function stopPolling() {
    if (pollHandle) {
        clearInterval(pollHandle);
    }
    pollHandle = null;
}
// إنشاء محادثة جديدة
$("startForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    clearNotice();
    const name = $("visitorName").value.trim();
    if (name.length < 2) {
        showNotice("يرجى كتابة اسمك بشكل صحيح.");
        return;
    }
    const button = $("startButton");
    button.disabled = true;
    button.textContent = "جارٍ إنشاء المحادثة...";
    try {
        const data = await api({
            action: "create_chat",
            name: name,
        });
        chatId = data.chat.id;
        accessToken = data.access_token;
        // الاحتفاظ بالمحادثة في الجلسة الحالية
        sessionStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify({
            chat_id: chatId,
            access_token: accessToken,
            visitor_name: data.chat.visitor_name,
        }));
        lastRendered = "";
        showChat(data.chat);
        startPolling();
    }
    catch (error) {
        showNotice(portalErrorMessage(error));
    }
    finally {
        button.disabled = false;
        button.textContent = "ابدأ المحادثة";
    }
});
// إرسال رسالة
$("sendForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    const message = $("messageInput").value.trim();
    if (!message)
        return;
    const button = $("sendButton");
    button.disabled = true;
    try {
        await api({
            action: "visitor_send",
            chat_id: chatId,
            access_token: accessToken,
            message: message,
        });
        $("messageInput").value = "";
        await refreshMessages();
    }
    catch (error) {
        showNotice(portalErrorMessage(error));
    }
    finally {
        button.disabled = false;
    }
});
// بدء محادثة جديدة
$("newChatButton").addEventListener("click", function () {
    stopPolling();
    sessionStorage.removeItem(CHAT_STORAGE_KEY);
    chatId = null;
    accessToken = null;
    lastRendered = "";
    $("chatArea").style.display = "none";
    $("startArea").style.display = "block";
    $("messages").replaceChildren();
    clearNotice();
});
// استعادة المحادثة عند إعادة تحميل الصفحة
function resumeSaved() {
    try {
        const saved = JSON.parse(sessionStorage.getItem(CHAT_STORAGE_KEY) || "null");
        if (saved && saved.chat_id && saved.access_token) {
            chatId = saved.chat_id;
            accessToken = saved.access_token;
            showChat({
                visitor_name: saved.visitor_name || "المراجع",
            });
            startPolling();
        }
    }
    catch (error) {
        console.error(error);
    }
}
resumeSaved();
