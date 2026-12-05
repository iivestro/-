"use strict";
function patientEmergencyNotice(text, error = true) {
    const box = el("patientEmergencyNotice");
    box.textContent = text || "";
    box.classList.toggle("hidden", !text);
    box.classList.toggle("status-rejected", Boolean(error && text));
    box.classList.toggle("status-pending", Boolean(!error && text));
}
async function patientEmergencyApi(payload) {
    const { data, error } = await db.functions.invoke("emergency-chat", {
        body: payload,
    });
    if (error) {
        let details = "";
        try {
            details = (await error.context?.json())?.error || "";
        }
        catch { }
        throw new Error(details || "تعذر الاتصال بمحادثة الطوارئ.");
    }
    if (data?.error)
        throw new Error(data.error);
    return data || {};
}
function patientEmergencyStorageKey() {
    return "balsam_patient_emergency_chat_" + patientState.currentPatientId;
}
function stopPatientEmergencyPolling() {
    if (patientState.patientEmergencyPoll)
        clearInterval(patientState.patientEmergencyPoll);
    patientState.patientEmergencyPoll = null;
}
function showPatientEmergencyConversation(chat) {
    el("patientEmergencyStart").classList.add("hidden");
    el("patientEmergencyConversation").classList.remove("hidden");
    el("patientEmergencyChatTitle").textContent =
        "محادثة " + (chat.visitor_name || patientState.currentPatientName || "المراجع");
    patientEmergencyNotice("");
}
async function openEmergencyChat() {
    hideAllViews();
    el("emergencyChat").classList.remove("hidden");
    patientEmergencyNotice("");
    const savedKey = patientEmergencyStorageKey();
    try {
        const saved = JSON.parse(sessionStorage.getItem(savedKey) || "null");
        if (saved?.chat_id &&
            saved?.access_token &&
            saved?.patient_id === patientState.currentPatientId) {
            patientState.patientEmergencyChatId = saved.chat_id;
            patientState.patientEmergencyAccessToken = saved.access_token;
            showPatientEmergencyConversation({ visitor_name: saved.visitor_name });
            await refreshPatientEmergencyMessages();
            patientState.patientEmergencyPoll = setInterval(refreshPatientEmergencyMessages, 4000);
            return;
        }
    }
    catch { }
    sessionStorage.removeItem(savedKey);
    patientState.patientEmergencyChatId = "";
    patientState.patientEmergencyAccessToken = "";
    el("patientEmergencyStart").classList.remove("hidden");
    el("patientEmergencyConversation").classList.add("hidden");
}
async function startPatientEmergencyChat() {
    if (!patientState.currentPatientId) {
        patientEmergencyNotice("سجّل الدخول إلى حساب المراجع أولاً.");
        return;
    }
    const button = el("patientEmergencyStartButton");
    button.disabled = true;
    button.textContent = "جارٍ فتح المحادثة...";
    try {
        const result = await patientEmergencyApi({
            action: "create_chat",
            name: patientState.currentPatientName,
            patient_id: patientState.currentPatientId,
        });
        patientState.patientEmergencyChatId = result.chat.id;
        patientState.patientEmergencyAccessToken = result.access_token;
        sessionStorage.setItem(patientEmergencyStorageKey(), JSON.stringify({
            chat_id: patientState.patientEmergencyChatId,
            access_token: patientState.patientEmergencyAccessToken,
            patient_id: patientState.currentPatientId,
            visitor_name: result.chat.visitor_name,
        }));
        patientState.patientEmergencyMessagesSignature = "";
        showPatientEmergencyConversation(result.chat);
        await refreshPatientEmergencyMessages();
        stopPatientEmergencyPolling();
        patientState.patientEmergencyPoll = setInterval(refreshPatientEmergencyMessages, 4000);
    }
    catch (error) {
        patientEmergencyNotice(portalErrorMessage(error) || "تعذر فتح المحادثة.");
    }
    finally {
        button.disabled = false;
        button.textContent = "فتح محادثة الطوارئ";
    }
}
async function refreshPatientEmergencyMessages() {
    if (!patientState.patientEmergencyChatId ||
        !patientState.patientEmergencyAccessToken ||
        patientState.patientEmergencyRefreshBusy ||
        el("emergencyChat").classList.contains("hidden"))
        return;
    patientState.patientEmergencyRefreshBusy = true;
    try {
        const result = await patientEmergencyApi({
            action: "visitor_get",
            chat_id: patientState.patientEmergencyChatId,
            access_token: patientState.patientEmergencyAccessToken,
        });
        renderPatientEmergencyMessages(result.messages || []);
        if (result.chat?.status === "closed") {
            el("patientEmergencyConnection").textContent = "المحادثة مغلقة";
            el("patientEmergencyForm").classList.add("hidden");
            stopPatientEmergencyPolling();
        }
    }
    catch (error) {
        if ((portalErrorMessage(error) || "").includes("انتهت المحادثة")) {
            stopPatientEmergencyPolling();
            patientState.patientEmergencyChatId = "";
            patientState.patientEmergencyAccessToken = "";
            sessionStorage.removeItem(patientEmergencyStorageKey());
            el("patientEmergencyMessages").replaceChildren();
            el("patientEmergencyConnection").textContent = "انتهت المحادثة";
            el("patientEmergencyForm").classList.add("hidden");
            patientEmergencyNotice("انتهت المحادثة، ولم تعد الرسائل والصور متاحة.", false);
        }
        else {
            patientEmergencyNotice(portalErrorMessage(error) || "تعذر تحديث المحادثة.");
        }
    }
    finally {
        patientState.patientEmergencyRefreshBusy = false;
    }
}
function renderPatientEmergencyMessages(messages) {
    const signature = messages.map((item) => item.id).join("|");
    if (signature === patientState.patientEmergencyMessagesSignature)
        return;
    patientState.patientEmergencyMessagesSignature = signature;
    const box = el("patientEmergencyMessages");
    const nearBottom = box.scrollHeight - box.clientHeight - box.scrollTop < 100;
    box.replaceChildren();
    if (!messages.length) {
        const empty = document.createElement("p");
        empty.className = "muted";
        empty.textContent = "أرسل رسالتك للطبيب لبدء المحادثة.";
        box.appendChild(empty);
    }
    messages.forEach((item) => {
        const bubble = document.createElement("article");
        bubble.className =
            "emergency-bubble " +
                (item.sender_type === "doctor" ? "doctor" : "patient");
        const meta = document.createElement("div");
        meta.className = "emergency-meta";
        meta.textContent =
            (item.sender_type === "doctor" ? "طبيب الطوارئ" : "أنت") +
                " · " +
                new Date(item.created_at).toLocaleTimeString("ar-IQ", {
                    hour: "2-digit",
                    minute: "2-digit",
                });
        bubble.appendChild(meta);
        if (item.message) {
            const content = document.createElement("div");
            content.textContent = item.message;
            bubble.appendChild(content);
        }
        if (item.attachment_url) {
            const link = document.createElement("a");
            link.className = "emergency-attachment-link";
            link.href = item.attachment_url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.referrerPolicy = "no-referrer";
            link.title = "اضغط لفتح الصورة بالحجم الكامل";
            const img = document.createElement("img");
            img.className = "emergency-attachment";
            img.src = item.attachment_url;
            img.alt = "اضغط لفتح الصورة المرفقة بالحجم الكامل";
            img.loading = "lazy";
            img.referrerPolicy = "no-referrer";
            link.appendChild(img);
            bubble.appendChild(link);
        }
        box.appendChild(bubble);
    });
    if (nearBottom)
        box.scrollTop = box.scrollHeight;
}
function clearPatientEmergencyPhoto() {
    const input = el("patientEmergencyPhoto");
    input.value = "";
    el("patientEmergencyPhotoName").textContent =
        "JPG أو PNG أو WebP، حتى 5 ميغابايت";
    el("patientEmergencyPreview").classList.add("hidden");
    if (patientState.patientEmergencyPreviewUrl)
        URL.revokeObjectURL(patientState.patientEmergencyPreviewUrl);
    patientState.patientEmergencyPreviewUrl = "";
}
el("patientEmergencyPhoto").addEventListener("change", () => {
    const file = el("patientEmergencyPhoto").files?.[0];
    if (!file) {
        clearPatientEmergencyPhoto();
        return;
    }
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type) || file.size > 5 * 1024 * 1024) {
        clearPatientEmergencyPhoto();
        patientEmergencyNotice("اختر صورة JPG أو PNG أو WebP لا يتجاوز حجمها 5 ميغابايت.");
        return;
    }
    patientEmergencyNotice("");
    el("patientEmergencyPhotoName").textContent = file.name;
    const preview = el("patientEmergencyPreview");
    if (patientState.patientEmergencyPreviewUrl)
        URL.revokeObjectURL(patientState.patientEmergencyPreviewUrl);
    patientState.patientEmergencyPreviewUrl = URL.createObjectURL(file);
    preview.src = patientState.patientEmergencyPreviewUrl;
    preview.classList.remove("hidden");
});
el("patientEmergencyForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (patientState.patientEmergencyBusy || !patientState.patientEmergencyChatId)
        return;
    const message = el("patientEmergencyText").value.trim();
    const file = el("patientEmergencyPhoto").files?.[0] || null;
    if (!message && !file) {
        patientEmergencyNotice("اكتب رسالة أو أرفق صورة.");
        return;
    }
    if (message.length > 2000) {
        patientEmergencyNotice("يجب ألا تتجاوز الرسالة 2000 حرف.");
        return;
    }
    patientState.patientEmergencyBusy = true;
    el("patientEmergencySendButton").disabled = true;
    try {
        let attachment_path = "";
        if (file) {
            const upload = await patientEmergencyApi({
                action: "visitor_upload_url",
                chat_id: patientState.patientEmergencyChatId,
                access_token: patientState.patientEmergencyAccessToken,
                content_type: file.type,
            });
            const { error: uploadError } = await db.storage
                .from("emergency-chat-attachments")
                .uploadToSignedUrl(upload.path, upload.token, file, {
                contentType: file.type,
            });
            if (uploadError)
                throw new Error("تعذر رفع الصورة. حاول بصورة أصغر أو بصيغة JPG أو PNG أو WebP.");
            attachment_path = upload.path;
        }
        await patientEmergencyApi({
            action: "visitor_send",
            chat_id: patientState.patientEmergencyChatId,
            access_token: patientState.patientEmergencyAccessToken,
            message,
            attachment_path,
        });
        el("patientEmergencyText").value = "";
        clearPatientEmergencyPhoto();
        patientEmergencyNotice("تم إرسال رسالتك للطبيب.", false);
        patientState.patientEmergencyMessagesSignature = "";
        await refreshPatientEmergencyMessages();
    }
    catch (error) {
        patientEmergencyNotice(portalErrorMessage(error) || "تعذر إرسال الرسالة.");
    }
    finally {
        patientState.patientEmergencyBusy = false;
        el("patientEmergencySendButton").disabled = false;
    }
});
