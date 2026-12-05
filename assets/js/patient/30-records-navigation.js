"use strict";
async function loadMedicalHistory() {
    const messageBox = el("medicalHistoryMessage");
    const chronicInput = el("chronicConditions");
    const complaintsInput = el("currentComplaints");
    if (!messageBox || !chronicInput || !complaintsInput)
        return;
    messageBox.textContent = "جاري تحميل السجل الصحي...";
    const { data: { user }, error: authError, } = await db.auth.getUser();
    if (authError || !user) {
        messageBox.textContent = "انتهت الجلسة. سجّل الدخول مجدداً.";
        return;
    }
    const { data, error } = await haderMedicalHistory(db, "read", user.id);
    if (error) {
        messageBox.textContent = "تعذر تحميل السجل الصحي. حاول تحديث الصفحة.";
        return;
    }
    chronicInput.value = data?.chronic_conditions || "";
    complaintsInput.value = data?.current_complaints || "";
    messageBox.textContent = data?.updated_at
        ? "آخر تحديث: " +
            new Intl.DateTimeFormat("ar-IQ", {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: "Asia/Baghdad",
            }).format(new Date(data.updated_at))
        : "أضف معلوماتك الصحية واحفظها لتظهر في سجلك الطبي.";
}
async function saveMedicalHistory() {
    const messageBox = el("medicalHistoryMessage");
    const chronic = el("chronicConditions").value.trim();
    const complaints = el("currentComplaints").value.trim();
    if (chronic.length > 8000 || complaints.length > 8000) {
        messageBox.textContent = "اختصر النص إلى 8000 حرف كحد أقصى لكل حقل.";
        return;
    }
    const { data: { user }, error: authError, } = await db.auth.getUser();
    if (authError || !user) {
        messageBox.textContent = "انتهت الجلسة. سجّل الدخول مجدداً.";
        return;
    }
    const button = el("saveMedicalHistoryButton");
    button.disabled = true;
    messageBox.textContent = "جاري حفظ معلوماتك الصحية...";
    try {
        const { error } = await haderMedicalHistory(db, "save", user.id, chronic, complaints);
        if (error)
            throw error;
        messageBox.textContent = "تم حفظ معلوماتك في سجلك الطبي.";
    }
    catch (error) {
        console.warn("Medical history save failed:", error);
        messageBox.textContent =
            "تعذر حفظ السجل الطبي. تحقق من الاتصال وحاول مجدداً.";
    }
    finally {
        button.disabled = false;
    }
}
async function loadMedicalRecords() {
    const container = el("medicalRecordsList");
    if (!container)
        return;
    container.textContent = "جاري تحميل التقارير...";
    const { data: { user }, } = await db.auth.getUser();
    if (!user)
        return;
    const { data, error } = await db
        .from("patient_medical_records")
        .select("id,title,record_date,file_name,file_path,mime_type,file_size,created_at")
        .eq("patient_id", user.id)
        .order("record_date", { ascending: false })
        .order("created_at", { ascending: false });
    if (error) {
        container.textContent = "تعذر تحميل السجل الطبي: " + error.message;
        return;
    }
    if (!data?.length) {
        container.textContent = "لم تضف تقارير إلى سجلك الطبي بعد.";
        return;
    }
    const links = new Map();
    const paths = [...new Set(data.map(record => record.file_path))];
    for (let index = 0; index < paths.length; index += 100) {
        const { data: signed } = await db.storage.from("patient-medical-records")
            .createSignedUrls(paths.slice(index, index + 100), 300);
        for (const result of signed ?? []) {
            if (!result.error && result.path && result.signedUrl)
                links.set(result.path, result.signedUrl);
        }
    }
    const fragment = document.createDocumentFragment();
    for (const record of data) {
        const row = document.createElement("article");
        row.className = "medical-record-item";
        const details = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = record.title;
        const meta = document.createElement("div");
        meta.className = "record-meta";
        meta.textContent =
            "تاريخ التقرير: " + record.record_date + " · " + record.file_name;
        details.append(title, meta);
        const actions = document.createElement("div");
        const url = links.get(record.file_path);
        if (url) {
            const link = document.createElement("a");
            link.href = url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = "فتح التقرير";
            actions.append(link);
        }
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "secondary";
        remove.textContent = "حذف";
        remove.onclick = () => deleteMedicalRecord(record, remove);
        actions.append(remove);
        row.append(details, actions);
        fragment.append(row);
    }
    container.replaceChildren(fragment);
}
async function uploadMedicalRecord() {
    const fileInput = el("medicalRecordFile"), file = fileInput.files?.[0];
    const title = el("medicalRecordTitle").value.trim() || file?.name || "";
    const recordDate = el("medicalRecordDate").value;
    const allowed = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
    if (!file) {
        el("medicalRecordMessage").textContent = "اختر ملف التقرير أولاً.";
        return;
    }
    if (!allowed.includes(file.type) || file.size > 10 * 1024 * 1024) {
        el("medicalRecordMessage").textContent =
            "الملف يجب أن يكون PDF أو JPG أو PNG أو WEBP وبحجم لا يتجاوز 10 MB.";
        return;
    }
    if (!recordDate) {
        el("medicalRecordMessage").textContent = "حدد تاريخ التقرير.";
        return;
    }
    const { data: { user }, error: authError, } = await db.auth.getUser();
    if (authError || !user) {
        el("medicalRecordMessage").textContent = "انتهت الجلسة. سجل الدخول مجدداً.";
        return;
    }
    const button = el("uploadMedicalRecordButton");
    button.disabled = true;
    el("medicalRecordMessage").textContent = "جارٍ رفع التقرير بشكل خاص...";
    const extension = (file.name.split(".").pop() || "file")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")
        .slice(0, 8) || "file";
    const filePath = user.id + "/" + crypto.randomUUID() + "." + extension;
    try {
        const { error: uploadError } = await db.storage
            .from("patient-medical-records")
            .upload(filePath, file, { contentType: file.type, upsert: false });
        if (uploadError)
            throw uploadError;
        const { error: rowError } = await db
            .from("patient_medical_records")
            .insert({
            patient_id: user.id,
            title: title.slice(0, 180),
            record_date: recordDate,
            file_name: file.name,
            file_path: filePath,
            mime_type: file.type,
            file_size: file.size,
        });
        if (rowError) {
            await db.storage.from("patient-medical-records").remove([filePath]);
            throw rowError;
        }
        el("medicalRecordMessage").textContent =
            "تمت إضافة التقرير إلى سجلك الطبي الخاص.";
        el("medicalRecordTitle").value = "";
        fileInput.value = "";
        await loadMedicalRecords();
    }
    catch (error) {
        el("medicalRecordMessage").textContent =
            "تعذر إضافة التقرير: " + portalErrorMessage(error);
    }
    finally {
        button.disabled = false;
    }
}
async function deleteMedicalRecord(record, button) {
    if (!confirm("هل تريد حذف هذا التقرير من سجلك الطبي؟"))
        return;
    button.disabled = true;
    const { error: removeError } = await db.storage
        .from("patient-medical-records")
        .remove([record.file_path]);
    if (removeError) {
        button.disabled = false;
        alert("تعذر حذف الملف: " + removeError.message);
        return;
    }
    const { error } = await db
        .from("patient_medical_records")
        .delete()
        .eq("id", record.id);
    if (error) {
        button.disabled = false;
        alert("حُذف الملف لكن تعذر حذف بياناته: " + error.message);
        return;
    }
    await loadMedicalRecords();
}
async function cancelIndependentAppointment(id, button) {
    if (!confirm("هل تريد إلغاء طلب الموعد؟"))
        return;
    button.disabled = true;
    const { data, error } = await haderDecideBooking(db, "doctor", {
        p_appointment_id: id,
        p_action: "cancel",
        p_appointment_at: null,
        p_rejection_reason: null,
    });
    if (error || !data?.success) {
        button.disabled = false;
        alert("تعذر إلغاء الطلب: " + (error?.message || "لم يتم التأكيد"));
        return;
    }
    await loadMyAppointments();
}
async function cancelCenterAppointment(id, button) {
    if (!confirm("هل تريد إلغاء هذا الطلب؟"))
        return;
    button.disabled = true;
    const { data, error } = await haderDecideBooking(db, "center", {
        p_appointment_id: id,
        p_action: "cancel",
        p_appointment_at: null,
        p_rejection_reason: null,
    });
    if (error || !data?.success) {
        button.disabled = false;
        alert("تعذر إلغاء الطلب: " + (error?.message || "لم يتم التأكيد"));
        return;
    }
    await loadMyAppointments();
}
function homeServiceStatus(status) {
    const labels = {
        pending: "بانتظار رد مقدم الخدمة",
        quoted: "بانتظار موافقتك على العرض",
        confirmed: "تم قبول الطلب",
        en_route: "مقدم الخدمة في الطريق",
        arrived: "وصل مقدم الخدمة",
        completed: "مكتمل",
        results_ready: "نتائج المختبر جاهزة",
        cancelled: "ملغي",
    };
    return labels[status] || "قيد المعالجة";
}
function appointmentStatus(status) {
    const labels = {
        pending: "قيد الانتظار",
        approved: "مقبول",
        confirmed: "مؤكد",
        rejected: "مرفوض",
        cancelled: "ملغي",
        completed: "مكتمل",
    };
    return labels[status] || status || "غير محدد";
}
function openMyAppointments() {
    patientState.previousView = patientState.currentCenterId
        ? "centerDoctors"
        : el("centers").classList.contains("hidden")
            ? "portals"
            : "centers";
    el("portalChoices").classList.add("hidden");
    el("centers").classList.add("hidden");
    el("doctors").classList.add("hidden");
    el("patientMedicalRecord").classList.add("hidden");
    el("myAppointments").classList.remove("hidden");
    el("myBookingsButton").classList.add("hidden");
    loadMyAppointments().catch(() => alert("تعذر تحميل الحجوزات. حاول مجدداً."));
    window.scrollTo({ top: 0, behavior: "smooth" });
}
function backToPrevious() {
    el("myAppointments").classList.add("hidden");
    if (patientState.previousView === "centerDoctors") {
        el("doctors").classList.remove("hidden");
    }
    else if (patientState.previousView === "centers") {
        el("centers").classList.remove("hidden");
    }
    else {
        el("portalChoices").classList.remove("hidden");
    }
    el("myBookingsButton").classList.remove("hidden");
}
function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
    })[char] ?? char);
}
async function refreshPortal() {
    if (patientState.portalRefreshBusy)
        return;
    patientState.portalRefreshBusy = true;
    try {
        const { data: { session }, } = await db.auth.getSession();
        if (!session) {
            haderSetApproved(false);
            el("portalTopbar").classList.add("hidden");
            el("myBookingsButton").classList.add("hidden");
            return;
        }
        const { data: profile, error } = await db
            .from("profiles")
            .select("role,approval_status")
            .eq("id", session.user.id)
            .maybeSingle();
        if (error)
            throw error;
        if (profile?.role === "patient" &&
            profile?.approval_status === "approved") {
            await loadMyAppointments();
            if (!el("centers").classList.contains("hidden"))
                await loadMedicalCenters();
            if (!el("patientMedicalRecord").classList.contains("hidden"))
                await Promise.all([loadMedicalHistory(), loadMedicalRecords()]);
        }
        else {
            await loadAccount();
        }
    }
    catch (e) {
        console.warn("Portal refresh:", e);
    }
    finally {
        patientState.portalRefreshBusy = false;
    }
}
async function logout() {
    await db.auth.signOut();
    location.reload();
}
const patientOfferDialogs = new Map();
async function openPatientOffers(audience) {
    if (!document.body.classList.contains("hader-approved"))
        return;
    if (!["doctor", "medical_center"].includes(audience))
        return;
    try {
        const { createOffersDialog } = await import("../../../visual/portal-offers.js?v=3");
        if (!document.body.classList.contains("hader-approved"))
            return;
        if (!patientOfferDialogs.has(audience))
            patientOfferDialogs.set(audience, createOffersDialog(db, false, audience));
        patientOfferDialogs.get(audience)?.();
    }
    catch (error) {
        console.warn("Patient offers:", error);
        haderInfo("العروض", "تعذر فتح العروض، حاول مجدداً.");
    }
}
function haderSetApproved(approved) {
    document.body.classList.toggle("hader-approved", approved);
    el("haderBottom").classList.toggle("hidden", !approved);
    el("haderTopTools").classList.toggle("hidden", !approved);
    if (!approved)
        for (const id of ["haderMoreDialog", "haderInfoDialog"])
            if (el(id).open)
                el(id).close();
}
function haderGo(view) {
    if (!document.body.classList.contains("hader-approved"))
        return;
    if (el("haderMoreDialog").open)
        el("haderMoreDialog").close();
    hideAllViews();
    if (view === "home")
        backToPortals();
    else if (view === "record")
        openPatientMedicalRecord();
    else if (view === "bookings")
        openMyAppointments();
    else if (view === "doctors")
        openDoctorsPortal();
    else if (view === "centers")
        openCentersPortal();
    else if (view === "emergency")
        openEmergencyChat().catch(() => alert("تعذر فتح المحادثة. حاول مجدداً."));
    haderUpdateNav();
}
function haderUpdateNav() {
    for (const [id, view] of [
        ["haderNavHome", "portalChoices"],
        ["haderNavRecord", "patientMedicalRecord"],
        ["haderNavBookings", "myAppointments"],
    ]) {
        const a = el(id), active = !el(view).classList.contains("hidden");
        a.classList.toggle("active", active);
        if (active)
            a.setAttribute("aria-current", "page");
        else
            a.removeAttribute("aria-current");
    }
}
function haderMore() {
    if (document.body.classList.contains("hader-approved") &&
        !el("haderMoreDialog").open)
        el("haderMoreDialog").showModal();
}
function haderInfo(title, content) {
    if (!document.body.classList.contains("hader-approved"))
        return;
    if (el("haderMoreDialog").open)
        el("haderMoreDialog").close();
    el("haderInfoTitle").textContent = title;
    el("haderInfoText").textContent = content;
    if (!el("haderInfoDialog").open)
        el("haderInfoDialog").showModal();
}
function haderProfile() {
    haderInfo("حسابي الشخصي", "اسم المراجع: " + patientState.currentPatientName);
}
const haderObserver = new MutationObserver(haderUpdateNav);
for (const id of [
    "portalChoices",
    "patientMedicalRecord",
    "myAppointments",
])
    haderObserver.observe(el(id), {
        attributes: true,
        attributeFilter: ["class"],
    });
el("doctorSearch").addEventListener("input", filterDoctors);
db.auth.getSession().then(({ data }) => {
    if (data.session)
        return loadAccount();
}).catch(() => alert("تعذر التحقق من جلسة الدخول."));
setInterval(() => {
    if (!document.hidden)
        refreshPortal().catch(() => console.warn("Portal refresh failed"));
}, 30000);
