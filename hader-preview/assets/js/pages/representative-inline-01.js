"use strict";
function portalErrorMessage(reason) {
    return typeof reason === "object" && reason !== null && "message" in reason
        ? String(reason.message)
        : "";
}
"use strict";
const SUPABASE_URL = HADER_SUPABASE_CONFIG.url;
const SUPABASE_KEY = HADER_SUPABASE_CONFIG.publishableKey;
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
let currentUser = null;
let currentRep = null;
let doctorMap = {};
let loadingBookings = false;
let refreshTimer = null;
let repRealtimeChannel = null;
const el = (id) => document.getElementById(id);
function showRepresentativeNotification(item) {
    const box = el("repAppointmentNotice");
    if (!box || !item)
        return;
    box.textContent =
        (item.title || "موعد زيارة المندوب") +
            " — " +
            (item.message || "تم تحديد وقت دخول زيارتك.");
    box.hidden = false;
    box.classList.add("visible");
}
async function loadLatestRepresentativeNotification() {
    if (!currentUser)
        return;
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await db
        .from("notifications")
        .select("id,title,message,created_at")
        .eq("user_id", currentUser.id)
        .eq("title", "موعد زيارة المندوب")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(1);
    if (error) {
        console.warn("تعذر تحميل إشعار موعد المندوب:", error.message);
        return;
    }
    if (data && data[0])
        showRepresentativeNotification(data[0]);
}
function subscribeToRepresentativeUpdates() {
    if (!currentUser)
        return;
    repRealtimeChannel = db
        .channel("rep-appointment-updates-" + currentUser.id)
        .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "rep_appointments",
        filter: "rep_profile_id=eq." + currentUser.id,
    }, () => {
        loadBookings().catch((error) => console.warn("تعذر تحديث حجوزات المندوب:", error.message));
    })
        .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "notifications",
        filter: "user_id=eq." + currentUser.id,
    }, (payload) => {
        if (payload.new && payload.new.title === "موعد زيارة المندوب") {
            showRepresentativeNotification(payload.new);
            message("وصل إشعار بموعد دخول جديد من الطبيب.");
            loadBookings().catch((error) => console.warn("تعذر تحديث حجوزات المندوب:", error.message));
        }
    })
        .subscribe();
}
function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (c) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
    })[c] ?? c);
}
function message(text) {
    el("mainMessage").textContent = text || "";
}
function showBlocked(text) {
    el("loading").classList.add("hidden");
    el("app").classList.add("hidden");
    el("blocked").classList.remove("hidden");
    el("blockedMessage").textContent = text;
}
function showSection(name, button) {
    document
        .querySelectorAll(".section")
        .forEach((x) => x.classList.remove("active"));
    document
        .querySelectorAll(".tab")
        .forEach((x) => x.classList.remove("active"));
    document.getElementById(name + "Section")?.classList.add("active");
    if (button)
        button.classList.add("active");
}
function statusText(status) {
    return ({
        pending: "قيد مراجعة الطبيب",
        approved: "تم قبول الزيارة",
        rejected: "مرفوض",
        cancelled: "ملغي",
        completed: "زيارة مكتملة",
    }[status] ||
        status ||
        "غير محدد");
}
function statusClass(status) {
    return ({
        pending: "status-pending",
        approved: "status-approved",
        rejected: "status-rejected",
        completed: "status-completed",
        cancelled: "status-cancelled",
    }[status] || "");
}
function formatDate(date) {
    if (!date)
        return "غير محدد";
    const d = new Date(date + "T12:00:00");
    return isNaN(d.getTime())
        ? date
        : d.toLocaleDateString("ar-IQ", { dateStyle: "full" });
}
function formatTime(time) {
    return time ? String(time).slice(0, 5) : "";
}
async function initialize() {
    try {
        // The protected profile query below validates this cached session through RLS.
        const { data: { session }, error, } = await db.auth.getSession();
        const user = session?.user;
        if (error || !user) {
            showBlocked("يرجى تسجيل الدخول أولاً من بوابة المندوبين.");
            return;
        }
        currentUser = user;
        // These independent lookups can complete in one network round trip.
        const [profileResult, repResult] = await Promise.all([
            db
                .from("profiles")
                .select("id,full_name,role,approval_status,governorate")
                .eq("id", user.id)
                .maybeSingle(),
            db
                .from("rep_accounts")
                .select("profile_id,status,employer_type,employer_name")
                .eq("profile_id", user.id)
                .maybeSingle(),
        ]);
        const { data: profile, error: profileError } = profileResult;
        const { data: rep, error: repError } = repResult;
        if (profileError)
            throw profileError;
        if (!profile || profile.role !== "representative") {
            await db.auth.signOut();
            showBlocked("هذا الحساب ليس حساب مندوب.");
            return;
        }
        if (repError)
            throw repError;
        if (!rep) {
            showBlocked("لم يتم العثور على بيانات المندوب. يرجى مراجعة الإدارة.");
            return;
        }
        if (profile.approval_status === "rejected" || rep.status === "rejected") {
            showBlocked("تم رفض طلب الحساب. يرجى التواصل مع الإدارة.");
            return;
        }
        if (profile.approval_status !== "approved" || rep.status !== "approved") {
            showBlocked("حسابك لا يزال بانتظار اعتماد الإدارة.");
            return;
        }
        if (rep.status === "suspended") {
            showBlocked("حسابك موقوف حالياً من الإدارة.");
            return;
        }
        currentRep = rep;
        el("welcomeName").textContent = profile.full_name || "مندوبنا";
        el("repName").textContent = profile.full_name || "—";
        el("repEmployer").textContent = rep.employer_name || "—";
        el("repType").textContent =
            rep.employer_type === "scientific_office" ? "مكتب علمي" : "شركة";
        el("repGovernorate").textContent = profile.governorate || "—";
        el("repStatus").textContent = "حساب معتمد";
        el("loading").classList.add("hidden");
        el("blocked").classList.add("hidden");
        el("app").classList.remove("hidden");
        await refreshAll();
        subscribeToRepresentativeUpdates();
        refreshTimer = setInterval(refreshAll, 60000);
    }
    catch (error) {
        console.error(error);
        showBlocked("حدث خطأ أثناء تحميل الحساب: " +
            (portalErrorMessage(error) || "خطأ غير معروف"));
    }
}
async function loadDoctorsAndSlots() {
    const list = el("doctorsList");
    list.innerHTML = '<div class="empty">جارٍ تحميل المواعيد...</div>';
    const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Baghdad",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(new Date());
    const { data: slots, error: slotError } = await db
        .from("rep_visit_slots")
        .select("id,doctor_id,visit_date,start_time,end_time,capacity,is_open")
        .eq("is_open", true)
        .eq("visit_date", today)
        .order("visit_date", { ascending: true })
        .order("start_time", { ascending: true });
    if (slotError)
        throw slotError;
    if (!slots || slots.length === 0) {
        list.innerHTML =
            '<div class="empty">لا توجد مواعيد استقبال مفتوحة حالياً. يرجى العودة لاحقاً.</div>';
        el("availableCount").textContent = "0";
        return;
    }
    const doctorIds = [...new Set(slots.map((s) => s.doctor_id))];
    const { data: doctors, error: doctorError } = await db
        .from("doctors")
        .select("id,profile_id,specialty_id,qualification,experience_years,photo_url,clinic_id,is_active")
        .in("id", doctorIds)
        .eq("is_active", true);
    if (doctorError)
        throw doctorError;
    const validDoctors = doctors || [];
    const profileIds = validDoctors.map((d) => d.profile_id);
    let profiles = [];
    if (profileIds.length) {
        const { data, error } = await db
            .from("profiles")
            .select("id,full_name")
            .in("id", profileIds);
        if (error)
            throw error;
        profiles = data || [];
    }
    let specialties = [];
    const specialtyIds = [
        ...new Set(validDoctors.map((d) => d.specialty_id).filter(Boolean)),
    ];
    if (specialtyIds.length) {
        const { data, error } = await db
            .from("specialties")
            .select("id,name_ar")
            .in("id", specialtyIds);
        if (error)
            throw error;
        specialties = data || [];
    }
    const profileMap = Object.fromEntries(profiles.map((p) => [p.id, p]));
    const specialtyMap = Object.fromEntries(specialties.map((s) => [s.id, s.name_ar]));
    doctorMap = {};
    validDoctors.forEach((d) => {
        doctorMap[d.id] = {
            ...d,
            name: profileMap[d.profile_id]?.full_name || "طبيب",
            specialty: specialtyMap[d.specialty_id] || "اختصاص غير محدد",
        };
    });
    const validSlots = slots.filter((s) => doctorMap[s.doctor_id]);
    el("availableCount").textContent = validSlots.length.toLocaleString("en-US");
    if (validSlots.length === 0) {
        list.innerHTML = '<div class="empty">لا توجد مواعيد متاحة حالياً.</div>';
        return;
    }
    const grouped = {};
    validSlots.forEach((slot) => {
        (grouped[slot.doctor_id] ||= []).push(slot);
    });
    list.innerHTML = "";
    Object.entries(grouped).forEach(([doctorId, doctorSlots]) => {
        const doctor = doctorMap[doctorId];
        if (!doctor)
            return;
        const card = document.createElement("article");
        card.className = "doctor-card";
        card.innerHTML = `
   <h3>${escapeHTML(doctor.name)}</h3>
   <p>${escapeHTML(doctor.specialty)}</p>
   <p>${escapeHTML(doctor.qualification || "")}</p>
   <div class="badge">مواعيد استقبال المندوبين</div>
   <div class="slots"></div>
  `;
        const slotsBox = card.querySelector(".slots");
        doctorSlots.forEach((slot) => {
            const slotBox = document.createElement("div");
            slotBox.className = "slot";
            slotBox.innerHTML = `
    <div class="slot-top">
     <strong>استقبال اليوم</strong>
     <span class="badge">متاح</span>
    </div>
    <p>من ${escapeHTML(formatTime(slot.start_time))} إلى ${escapeHTML(formatTime(slot.end_time))}</p>
    <label>ملاحظة للطبيب (اختياري)</label>
    <textarea maxlength="500" placeholder="اكتب سبب الزيارة أو الملاحظة..." id="note-${slot.id}"></textarea>
    <button type="button" class="book-button">حجز موعد الزيارة</button>
   `;
            slotBox.querySelector("button")?.addEventListener("click", () => {
                bookSlot(slot.id, slotBox.querySelector("textarea")?.value ?? "");
            });
            slotsBox?.appendChild(slotBox);
        });
        list.appendChild(card);
    });
}
async function bookSlot(slotId, notes) {
    if (!confirm("هل تريد إرسال طلب حجز هذا الموعد؟"))
        return;
    message("جارٍ إرسال طلب الحجز...");
    const buttons = document.querySelectorAll(".book-button");
    buttons.forEach((b) => (b.disabled = true));
    try {
        const { data, error } = await haderServiceRpc(db, "book_rep_visit", {
            p_slot_id: slotId,
            p_notes: notes.trim() || null,
        });
        if (error)
            throw error;
        message("تم إرسال طلب الزيارة بنجاح. ستظهر حالته في قسم حجوزاتي.");
        await refreshAll();
        showSection("bookings");
    }
    catch (error) {
        console.error(error);
        message("تعذر الحجز: " + (portalErrorMessage(error) || "حاول مرة أخرى."));
    }
    finally {
        buttons.forEach((b) => (b.disabled = false));
    }
}
async function loadBookings() {
    if (loadingBookings || !currentUser)
        return;
    loadingBookings = true;
    try {
        const { data, error } = await db
            .from("rep_appointments")
            .select("id,doctor_id,slot_id,status,notes,created_at,visit_at,rep_visit_slots(visit_date,start_time,end_time)")
            .eq("rep_profile_id", currentUser.id)
            .order("created_at", { ascending: false });
        if (error)
            throw error;
        const bookings = data || [];
        const list = el("bookingsList");
        list.innerHTML = "";
        el("bookingCount").textContent = bookings.length.toLocaleString("en-US");
        el("completedCount").textContent = bookings
            .filter((x) => x.status === "completed")
            .length.toLocaleString("en-US");
        if (bookings.length === 0) {
            list.innerHTML =
                '<div class="empty">لا توجد حجوزات حتى الآن. يمكنك اختيار موعد من قسم الأطباء.</div>';
            return;
        }
        bookings.forEach((item) => {
            const doctor = doctorMap[item.doctor_id];
            const slot = Array.isArray(item.rep_visit_slots)
                ? item.rep_visit_slots[0]
                : item.rep_visit_slots;
            const card = document.createElement("div");
            card.className = "slot";
            card.innerHTML = `
    <div class="slot-top">
     <strong>${escapeHTML(doctor?.name || "زيارة طبيب")}</strong>
     <span class="badge ${statusClass(item.status)}">${escapeHTML(statusText(item.status))}</span>
    </div>
    <p>التاريخ: ${escapeHTML(slot?.visit_date ? formatDate(slot.visit_date) : "غير متوفر")}</p>
    <p>وقت الدخول: ${escapeHTML(item.visit_at ? new Date(item.visit_at).toLocaleTimeString("ar-IQ", { timeZone: "Asia/Baghdad", hour: "2-digit", minute: "2-digit" }) : slot?.start_time ? "بانتظار تحديد الطبيب (" + formatTime(slot.start_time) + " - " + formatTime(slot.end_time) + ")" : "بانتظار تحديد الطبيب")}</p>
    <p>ملاحظتك: ${escapeHTML(item.notes || "لا توجد ملاحظات")}</p>
   `;
            list.appendChild(card);
        });
    }
    finally {
        loadingBookings = false;
    }
}
async function refreshAll() {
    if (!currentUser)
        return;
    try {
        message("جارٍ تحديث البيانات...");
        await Promise.all([
            loadDoctorsAndSlots(),
            loadBookings(),
            loadLatestRepresentativeNotification(),
        ]);
        message("تم تحديث البيانات.");
    }
    catch (error) {
        console.error(error);
        message("تعذر تحديث البيانات: " + (portalErrorMessage(error) || "خطأ غير معروف"));
    }
}
async function logout() {
    if (refreshTimer)
        clearInterval(refreshTimer);
    if (repRealtimeChannel)
        await db.removeChannel(repRealtimeChannel);
    await db.auth.signOut();
    window.location.href = "representatives.html";
}
initialize();
