"use strict";
function portalErrorMessage(reason) {
    return typeof reason === "object" && reason !== null && "message" in reason
        ? String(reason.message)
        : "";
}
"use strict";
const SUPABASE_URL = HADER_SUPABASE_CONFIG.url;
const SUPABASE_KEY = HADER_SUPABASE_CONFIG.publishableKey;
const FUNCTION_URL = SUPABASE_URL + "/functions/v1/emergency-chat";
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
let currentSession = null;
let selectedChatId = null;
let chats = [];
let listTimer = null;
let messageTimer = null;
let loadingMessages = false;
let renderedMessagesSignature = null;
let renderedChatHeaderState = null;
let renderedMessageLinks = new Map();
let sending = false;
function showError(element, message) {
    const box = $(element);
    if (box) {
        box.classList.remove("success-message");
        box.textContent = message || "";
    }
}
function showSuccess(message) {
    const box = $("globalError");
    box.classList.add("success-message");
    box.textContent = message || "";
}
function escapeText(value) {
    return String(value ?? "");
}
function formatDate(value) {
    if (!value)
        return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime()))
        return "";
    return date.toLocaleString("ar-IQ", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    });
}
async function api(action, extra = {}) {
    if (!currentSession?.access_token) {
        throw new Error("انتهت جلسة الدخول. سجّل الدخول مجدداً.");
    }
    if (haderServicesConfigured()) {
        const { data, error } = await haderServiceRequest(db, "emergency_doctor", {
            action,
            ...extra,
        });
        if (error)
            throw new Error(error.message);
        return data;
    }
    const response = await fetch(FUNCTION_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            apikey: SUPABASE_KEY,
            Authorization: "Bearer " + currentSession.access_token,
        },
        body: JSON.stringify({ action, ...extra }),
    });
    let data = {};
    try {
        data = await response.json();
    }
    catch (_) { }
    if (!response.ok || data.error) {
        throw new Error(data.error || "تعذر تنفيذ الطلب.");
    }
    return data;
}
function stopPolling() {
    if (listTimer)
        clearInterval(listTimer);
    if (messageTimer)
        clearInterval(messageTimer);
    listTimer = null;
    messageTimer = null;
}
async function validateAndOpen(session) {
    currentSession = session;
    // الدالة تتحقق من الدور والموافقة وحالة تفعيل الحساب من الخادم.
    const result = await api("doctor_list");
    $("loginSection").classList.add("hidden");
    $("dashboardSection").classList.remove("hidden");
    $("logoutBtn").classList.remove("hidden");
    $("doctorName").textContent = result.doctor_name || "طبيب الطوارئ";
    await loadChats();
    stopPolling();
    listTimer = setInterval(loadChats, 5000);
    messageTimer = setInterval(() => {
        if (selectedChatId)
            loadMessages(selectedChatId, true);
    }, 3500);
}
async function login(event) {
    event.preventDefault();
    showError("loginError", "");
    $("loginBtn").disabled = true;
    $("loginBtn").textContent = "جارٍ التحقق...";
    try {
        const email = $("email").value.trim();
        const password = $("password").value;
        const { data, error } = await db.auth.signInWithPassword({
            email,
            password,
        });
        if (error)
            throw error;
        if (!data.session)
            throw new Error("لم يتم إنشاء جلسة دخول.");
        await validateAndOpen(data.session);
    }
    catch (error) {
        currentSession = null;
        await db.auth.signOut();
        showError("loginError", portalErrorMessage(error) || "تعذر تسجيل الدخول.");
    }
    finally {
        $("loginBtn").disabled = false;
        $("loginBtn").textContent = "تسجيل الدخول";
    }
}
function renderChats() {
    const list = $("chatList");
    list.replaceChildren();
    if (!chats.length) {
        const empty = document.createElement("div");
        empty.className = "empty";
        empty.textContent = "لا توجد محادثات واردة حالياً.";
        list.appendChild(empty);
        return;
    }
    chats.forEach((chat) => {
        const item = document.createElement("div");
        item.className =
            "chat-item" + (chat.id === selectedChatId ? " active" : "");
        item.addEventListener("click", () => selectChat(chat.id));
        const name = document.createElement("strong");
        name.textContent = chat.visitor_name || "مراجع";
        const meta = document.createElement("div");
        meta.className = "chat-meta";
        const date = document.createElement("span");
        date.textContent = formatDate(chat.last_message_at || chat.created_at);
        const status = document.createElement("span");
        status.className =
            "chat-status" + (chat.status === "closed" ? " closed" : "");
        status.textContent = chat.status === "closed" ? "مغلقة" : "مفتوحة";
        meta.append(date, status);
        item.append(name, meta);
        list.appendChild(item);
    });
}
async function loadChats() {
    try {
        const result = await api("doctor_list");
        chats = Array.isArray(result.chats) ? result.chats : [];
        renderChats();
        if (selectedChatId && !chats.some((c) => c.id === selectedChatId)) {
            selectedChatId = null;
            showNoSelection();
        }
    }
    catch (error) {
        showError("globalError", portalErrorMessage(error));
        if (/جلسة|مخوّل|موقوف|تسجيل الدخول/.test(portalErrorMessage(error))) {
            await logout(false);
            showError("loginError", portalErrorMessage(error));
        }
    }
}
function showNoSelection() {
    renderedChatHeaderState = null;
    renderedMessagesSignature = null;
    renderedMessageLinks = new Map();
    $("chatHeader").replaceChildren();
    const title = document.createElement("h3");
    title.textContent = "محادثات الطوارئ";
    $("chatHeader").appendChild(title);
    $("messages").replaceChildren();
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "اختر محادثة من القائمة لعرض الرسائل.";
    $("messages").appendChild(empty);
    $("messageForm").classList.add("hidden");
}
async function selectChat(chatId) {
    selectedChatId = chatId;
    renderedChatHeaderState = null;
    renderedMessagesSignature = null;
    renderedMessageLinks = new Map();
    showError("globalError", "");
    renderChats();
    await loadMessages(chatId);
}
async function loadMessages(chatId, silent = false) {
    if (loadingMessages || !chatId)
        return;
    loadingMessages = true;
    try {
        const result = await api("doctor_get", { chat_id: chatId });
        if (selectedChatId !== chatId)
            return;
        const chat = result.chat || {};
        const headerState = [
            chatId,
            chat.status,
            chat.visitor_name,
            chat.created_at,
        ].join("|");
        if (headerState !== renderedChatHeaderState) {
            renderedChatHeaderState = headerState;
            $("chatHeader").replaceChildren();
            const info = document.createElement("div");
            const title = document.createElement("h3");
            title.textContent = chat.visitor_name || "محادثة المراجع";
            const sub = document.createElement("small");
            sub.textContent = "تاريخ بدء المحادثة: " + formatDate(chat.created_at);
            info.append(title, sub);
            const status = document.createElement("span");
            status.className =
                chat.status === "closed" ? "chat-status closed" : "chat-status";
            status.textContent = chat.status === "closed" ? "مغلقة" : "مفتوحة";
            const endButton = document.createElement("button");
            endButton.type = "button";
            endButton.className = "chat-end-button";
            endButton.textContent =
                chat.status === "open"
                    ? "إنهاء المحادثة وحذفها"
                    : "حذف المحادثة نهائياً";
            endButton.title =
                chat.status === "open"
                    ? "إنهاء المحادثة وحذف جميع الرسائل والصور"
                    : "حذف المحادثة المغلقة ورسائلها وصورها";
            endButton.addEventListener("click", () => endEmergencyChat(chatId, endButton));
            $("chatHeader").append(info, status, endButton);
        }
        const box = $("messages");
        const oldScroll = box.scrollTop;
        const wasNearBottom = box.scrollHeight - box.clientHeight - oldScroll < 90;
        const messages = Array.isArray(result.messages) ? result.messages : [];
        const signature = messages
            .map((msg) => String(msg.id) + ":" + String(msg.attachment_path || ""))
            .join("|");
        if (signature !== renderedMessagesSignature) {
            renderedMessagesSignature = signature;
            renderedMessageLinks = new Map();
            box.replaceChildren();
            if (!messages.length) {
                const empty = document.createElement("div");
                empty.className = "empty";
                empty.textContent =
                    "لا توجد رسائل بعد. يمكنك بدء المحادثة بالرد على المراجع.";
                box.appendChild(empty);
            }
            messages.forEach((msg) => {
                const bubble = document.createElement("div");
                bubble.className =
                    "message " + (msg.sender_type === "doctor" ? "doctor" : "visitor");
                if (msg.message) {
                    const content = document.createElement("div");
                    content.textContent = escapeText(msg.message || "");
                    bubble.appendChild(content);
                }
                const meta = document.createElement("small");
                meta.textContent =
                    (msg.sender_type === "doctor" ? "الطبيب" : "المراجع") +
                        " · " +
                        formatDate(msg.created_at);
                if (msg.attachment_url) {
                    const link = document.createElement("a");
                    link.className = "message-image-link";
                    link.href = msg.attachment_url;
                    link.target = "_blank";
                    link.rel = "noopener noreferrer";
                    link.referrerPolicy = "no-referrer";
                    link.title = "اضغط لفتح الصورة بالحجم الكامل";
                    const image = document.createElement("img");
                    image.src = msg.attachment_url;
                    image.alt = "اضغط لفتح صورة المراجع بالحجم الكامل";
                    image.loading = "lazy";
                    image.referrerPolicy = "no-referrer";
                    image.addEventListener("error", () => {
                        if (link.href && image.src !== link.href)
                            image.src = link.href;
                    });
                    link.appendChild(image);
                    bubble.appendChild(link);
                    renderedMessageLinks.set(String(msg.id), link);
                }
                bubble.appendChild(meta);
                box.appendChild(bubble);
            });
        }
        else {
            messages.forEach((msg) => {
                const link = renderedMessageLinks.get(String(msg.id));
                if (link && msg.attachment_url)
                    link.href = msg.attachment_url;
            });
        }
        if (wasNearBottom || !silent)
            box.scrollTop = box.scrollHeight;
        else
            box.scrollTop = oldScroll;
        const isOpen = chat.status === "open";
        $("messageForm").classList.toggle("hidden", !isOpen);
        $("messageInput").disabled = !isOpen;
        $("sendBtn").disabled = !isOpen;
    }
    catch (error) {
        if (!silent)
            showError("globalError", portalErrorMessage(error));
    }
    finally {
        loadingMessages = false;
    }
}
async function endEmergencyChat(chatId, button) {
    if (!chatId || button?.disabled)
        return;
    if (!confirm("سيؤدي ذلك إلى إنهاء المحادثة وحذف جميع رسائلها وصورها نهائياً. لا يمكن استعادتها. هل تريد المتابعة؟"))
        return;
    button.disabled = true;
    try {
        const result = await api("doctor_close", { chat_id: chatId });
        chats = chats.filter((chat) => chat.id !== chatId);
        if (selectedChatId === chatId) {
            selectedChatId = null;
            showNoSelection();
        }
        renderChats();
        showSuccess(result.message || "تم إنهاء المحادثة وحذف بياناتها.");
        await loadChats();
    }
    catch (error) {
        showError("globalError", portalErrorMessage(error) || "تعذر إنهاء المحادثة وحذف بياناتها.");
        if (selectedChatId === chatId)
            await loadMessages(chatId);
    }
    finally {
        if (button.isConnected)
            button.disabled = false;
    }
}
async function sendMessage(event) {
    event.preventDefault();
    if (sending || !selectedChatId)
        return;
    const message = $("messageInput").value.trim();
    if (!message)
        return;
    sending = true;
    $("sendBtn").disabled = true;
    try {
        await api("doctor_send", {
            chat_id: selectedChatId,
            message,
        });
        $("messageInput").value = "";
        await loadMessages(selectedChatId);
        await loadChats();
    }
    catch (error) {
        showError("globalError", portalErrorMessage(error));
    }
    finally {
        sending = false;
        $("sendBtn").disabled = false;
    }
}
async function logout(showLogin = true) {
    stopPolling();
    selectedChatId = null;
    chats = [];
    currentSession = null;
    await db.auth.signOut();
    $("dashboardSection").classList.add("hidden");
    $("logoutBtn").classList.add("hidden");
    if (showLogin) {
        $("loginSection").classList.remove("hidden");
        showError("loginError", "");
        showError("globalError", "");
    }
}
$("loginForm").addEventListener("submit", login);
$("messageForm").addEventListener("submit", sendMessage);
$("logoutBtn").addEventListener("click", () => logout(true));
$("refreshBtn").addEventListener("click", loadChats);
(async function init() {
    try {
        const { data, error } = await db.auth.getSession();
        if (error)
            throw error;
        if (data.session) {
            try {
                await validateAndOpen(data.session);
            }
            catch (error) {
                await db.auth.signOut();
                currentSession = null;
                $("loginSection").classList.remove("hidden");
                showError("loginError", portalErrorMessage(error));
            }
        }
    }
    catch (error) {
        showError("loginError", portalErrorMessage(error) || "تعذر التحقق من جلسة الدخول.");
    }
})();
