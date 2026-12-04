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
let currentDoctorId = null;
let currentCenterDoctorId = null;
let isCenterDoctor = false;
let doctorFee = null;
let appointmentsRefreshTimer = null;
let appointmentsLoading = false;
let repManagementLoading = false;
const days = [
    { number: 6, name: "السبت" },
    { number: 0, name: "الأحد" },
    { number: 1, name: "الاثنين" },
    { number: 2, name: "الثلاثاء" },
    { number: 3, name: "الأربعاء" },
    { number: 4, name: "الخميس" },
    { number: 5, name: "الجمعة" },
];
function showDoctorPanel(name) {
    const allowed = ["appointments", "approvals", "reps", "schedule"];
    if (!allowed.includes(name) || (name === "reps" && isCenterDoctor))
        return;
    const actual = name === "approvals" ? "appointments" : name;
    const list = document.getElementById("appointmentsList");
    list.classList.toggle("hader-pending-only", name === "approvals");
    const title = document.querySelector("#panel-appointments .panel-title h3");
    if (title)
        title.textContent =
            name === "approvals" ? "طلبات بانتظار الموافقة" : "حجوزات المراجعين";
    document
        .querySelectorAll(".workspace-panel")
        .forEach((p) => p.classList.toggle("active", p.id === "panel-" + actual));
    document
        .querySelectorAll(".doctor-nav [data-panel]")
        .forEach((button) => {
        const active = button.dataset.panel === name;
        button.classList.toggle("active", active);
        if (active)
            button.setAttribute("aria-current", "page");
        else
            button.removeAttribute("aria-current");
    });
    const target = document.getElementById("panel-" + actual);
    if (target)
        target.scrollIntoView({ behavior: "smooth", block: "start" });
}
function showMessage(id, message) {
    const element = document.getElementById(id);
    if (element)
        element.textContent = message;
}
function stopDoctorSession(message) {
    currentCenterDoctorId = null;
    isCenterDoctor = false;
    if (appointmentsRefreshTimer) {
        clearInterval(appointmentsRefreshTimer);
        appointmentsRefreshTimer = null;
    }
    currentDoctorId = null;
    doctorFee = null;
    appointmentsLoading = false;
    repManagementLoading = false;
    document.getElementById("app").style.display = "none";
    document.getElementById("login").style.display = "block";
    document.getElementById("headerActions").style.display = "none";
    showMessage("loginStatus", message);
}
async function blockInactiveDoctor() {
    await db.auth.signOut();
    stopDoctorSession("تم إيقاف حسابك من قبل الإدارة. لا يمكنك الدخول أو استقبال الحجوزات حالياً. يرجى مراجعة الإدارة لإعادة تفعيل حسابك.");
}
function startAppointmentsAutoRefresh() {
    if (appointmentsRefreshTimer)
        clearInterval(appointmentsRefreshTimer);
    appointmentsRefreshTimer = setInterval(() => {
        if (currentDoctorId || currentCenterDoctorId) {
            loadAppointments();
            loadRepManagement();
        }
    }, 60000);
}
async function loginDoctor() {
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    const button = document.getElementById("loginButton");
    showMessage("loginStatus", "جارٍ تسجيل الدخول...");
    button.disabled = true;
    const { data, error } = await db.auth.signInWithPassword({ email, password });
    button.disabled = false;
    if (error) {
        showMessage("loginStatus", "تعذر تسجيل الدخول: " + error.message);
        return;
    }
    await loadDoctor();
}
async function loadDoctor() {
    // The server-backed profile lookup below still verifies role and approval under RLS.
    const { data: { session }, error: authError, } = await db.auth.getSession();
    const user = session?.user;
    if (authError || !user) {
        stopDoctorSession("يرجى تسجيل الدخول.");
        return;
    }
    const { data: profile, error: profileError } = await db
        .from("profiles")
        .select("full_name,role,approval_status")
        .eq("id", user.id)
        .maybeSingle();
    if (profileError || !profile) {
        showMessage("loginStatus", "تعذر تحميل الملف الشخصي: " + (profileError?.message || "لا توجد بيانات"));
        return;
    }
    if (profile.role !== "doctor" || profile.approval_status !== "approved") {
        await db.auth.signOut();
        stopDoctorSession("هذا الحساب غير معتمد كحساب طبيب.");
        return;
    }
    let doctor = null;
    // Run independent data requests in parallel to remove serial network waits.
    const [centerDoctorResult, independentDoctorResult, phoneResult] = await Promise.all([
        db
            .from("center_doctors")
            .select("id,center_id,full_name,phone,specialty,qualification,experience_years,consultation_fee,bio,photo_url,is_active")
            .eq("profile_id", user.id)
            .maybeSingle(),
        db
            .from("doctors")
            .select("id,qualification,experience_years,consultation_fee,bio,photo_url,is_active,specialties(name_ar),clinics(name,address,maps_url)")
            .eq("profile_id", user.id)
            .maybeSingle(),
        db.rpc("get_my_private_phone"),
    ]);
    const { data: centerDoctor, error: centerDoctorError } = centerDoctorResult;
    if (centerDoctorError) {
        showMessage("loginStatus", "تعذر التحقق من ارتباط الطبيب بالمركز: " + centerDoctorError.message);
        return;
    }
    if (centerDoctor) {
        if (centerDoctor.is_active === false) {
            await blockInactiveDoctor();
            return;
        }
        isCenterDoctor = true;
        currentCenterDoctorId = centerDoctor.id;
        currentDoctorId = null;
        doctorFee = centerDoctor.consultation_fee;
        doctor = {
            id: null,
            qualification: centerDoctor.qualification,
            experience_years: centerDoctor.experience_years,
            consultation_fee: centerDoctor.consultation_fee,
            bio: centerDoctor.bio,
            photo_url: centerDoctor.photo_url,
            is_active: centerDoctor.is_active,
            specialties: { name_ar: centerDoctor.specialty },
            clinics: null,
        };
    }
    else {
        const { data: independentDoctor, error: doctorError } = independentDoctorResult;
        if (doctorError || !independentDoctor) {
            showMessage("loginStatus", "تعذر تحميل بيانات الطبيب: " +
                (doctorError?.message || "لا توجد بيانات"));
            return;
        }
        if (independentDoctor.is_active === false) {
            await blockInactiveDoctor();
            return;
        }
        doctor = independentDoctor;
        isCenterDoctor = false;
        currentCenterDoctorId = null;
        currentDoctorId = doctor.id;
        doctorFee = doctor.consultation_fee;
    }
    const { data: privatePhone, error: phoneError } = phoneResult;
    if (phoneError) {
        showMessage("loginStatus", "تعذر تحميل رقم الهاتف الخاص: " + phoneError.message);
        return;
    }
    if (!isCenterDoctor)
        currentDoctorId = doctor.id;
    doctorFee = doctor.consultation_fee;
    const fullName = profile.full_name || "دكتور";
    document.getElementById("welcomeName").textContent = fullName;
    document.getElementById("login").style.display = "none";
    document.getElementById("app").style.display = "block";
    document.getElementById("headerActions").style.display = "flex";
    await Promise.all([
        loadSchedule(),
        loadAppointments(),
        ...(isCenterDoctor ? [] : [loadRepManagement()]),
    ]);
    if (isCenterDoctor) {
        document.getElementById("panel-reps").style.display = "none";
        document.getElementById("repNavButton").style.display = "none";
        const nav = document.querySelector(".doctor-nav");
        if (nav)
            nav.style.gridTemplateColumns = "repeat(3,minmax(0,1fr))";
        showDoctorPanel("appointments");
    }
    startAppointmentsAutoRefresh();
}
function renderSchedule(records) {
    const container = document.getElementById("scheduleList");
    container.innerHTML = "";
    days.forEach((day) => {
        const record = records.find((item) => Number(item.day_of_week) === day.number);
        const row = document.createElement("div");
        row.className = "day";
        const title = document.createElement("strong");
        title.textContent = day.name;
        const label = document.createElement("label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.id = "available_" + day.number;
        checkbox.checked = record ? record.is_available : false;
        label.appendChild(checkbox);
        label.append(" متاح");
        const start = document.createElement("input");
        start.type = "time";
        start.id = "start_" + day.number;
        start.value = record?.start_time ? record.start_time.slice(0, 5) : "09:00";
        const end = document.createElement("input");
        end.type = "time";
        end.id = "end_" + day.number;
        end.value = record?.end_time ? record.end_time.slice(0, 5) : "14:00";
        row.append(title, label, start, end);
        {
            const unlimitedLabel = document.createElement("label");
            const unlimited = document.createElement("input");
            unlimited.type = "checkbox";
            unlimited.id = "unlimited_" + day.number;
            unlimited.checked = record ? record.unlimited_daily !== false : true;
            unlimitedLabel.append(unlimited, document.createTextNode(" غير محدد"));
            const max = document.createElement("input");
            max.type = "number";
            max.min = "1";
            max.max = "500";
            max.id = "max_" + day.number;
            max.placeholder = "الحد اليومي";
            max.value = String(record?.max_daily_patients ?? "");
            max.disabled = unlimited.checked;
            unlimited.addEventListener("change", () => {
                max.disabled = unlimited.checked;
            });
            row.append(unlimitedLabel, max);
        }
        container.appendChild(row);
    });
}
async function loadSchedule() {
    if (!currentDoctorId && !currentCenterDoctorId)
        return;
    showMessage("scheduleStatus", "جارٍ تحميل الدوام...");
    const { data, error } = isCenterDoctor
        ? await db
            .from("center_doctor_schedules")
            .select("id,center_doctor_id,day_of_week,start_time,end_time,is_available,unlimited_daily,max_daily_patients")
            .eq("center_doctor_id", currentCenterDoctorId)
        : await db
            .from("doctor_schedules")
            .select("id,doctor_id,day_of_week,start_time,end_time,is_available,unlimited_daily,max_daily_patients")
            .eq("doctor_id", currentDoctorId);
    if (error) {
        showMessage("scheduleStatus", "تعذر تحميل الدوام: " + error.message);
        return;
    }
    renderSchedule(data || []);
    showMessage("scheduleStatus", "تم تحميل الدوام الأسبوعي.");
}
async function saveSchedule() {
    if (!currentDoctorId && !currentCenterDoctorId)
        return;
    const button = document.getElementById("saveScheduleButton");
    button.disabled = true;
    showMessage("scheduleStatus", "جارٍ حفظ الدوام...");
    try {
        for (const day of days) {
            const available = scheduleInput("available_" + day.number).checked;
            const start = scheduleInput("start_" + day.number).value;
            const end = scheduleInput("end_" + day.number).value;
            if (available && (!start || !end || start >= end)) {
                showMessage("scheduleStatus", "تحقق من وقت بداية ونهاية دوام يوم " + day.name);
                return;
            }
            if (isCenterDoctor) {
                const unlimited = scheduleInput("unlimited_" + day.number).checked;
                const maxText = scheduleInput("max_" + day.number).value;
                const max = Number(maxText);
                if (available &&
                    !unlimited &&
                    (!Number.isInteger(max) || max < 1 || max > 500))
                    throw new Error("حدد حداً يومياً صحيحاً ليوم " + day.name + " أو اختر غير محدد.");
                const { data: existing, error: findError } = await db
                    .from("center_doctor_schedules")
                    .select("id")
                    .eq("center_doctor_id", currentCenterDoctorId)
                    .eq("day_of_week", day.number)
                    .limit(1)
                    .maybeSingle();
                if (findError)
                    throw findError;
                const values = {
                    center_doctor_id: currentCenterDoctorId,
                    day_of_week: day.number,
                    start_time: start || "09:00",
                    end_time: end || "14:00",
                    is_available: available,
                    unlimited_daily: unlimited,
                    max_daily_patients: unlimited ? null : max,
                };
                const result = existing
                    ? await db
                        .from("center_doctor_schedules")
                        .update(values)
                        .eq("id", existing.id)
                    : await db.from("center_doctor_schedules").insert(values);
                if (result.error)
                    throw result.error;
            }
            else {
                const { data: existing, error: findError } = await db
                    .from("doctor_schedules")
                    .select("id")
                    .eq("doctor_id", currentDoctorId)
                    .eq("day_of_week", day.number)
                    .limit(1)
                    .maybeSingle();
                if (findError)
                    throw findError;
                const unlimited = scheduleInput("unlimited_" + day.number).checked;
                const maxText = scheduleInput("max_" + day.number).value;
                const max = Number(maxText);
                if (available &&
                    !unlimited &&
                    (!Number.isInteger(max) || max < 1 || max > 500))
                    throw new Error("حدد حداً يومياً صحيحاً ليوم " + day.name + " أو اختر غير محدد.");
                const values = {
                    doctor_id: currentDoctorId,
                    day_of_week: day.number,
                    start_time: start || "09:00",
                    end_time: end || "14:00",
                    is_available: available,
                    unlimited_daily: unlimited,
                    max_daily_patients: unlimited ? null : max,
                };
                const result = existing
                    ? await db
                        .from("doctor_schedules")
                        .update(values)
                        .eq("id", existing.id)
                    : await db.from("doctor_schedules").insert(values);
                if (result.error)
                    throw result.error;
            }
        }
        showMessage("scheduleStatus", "تم حفظ الدوام الأسبوعي بنجاح.");
        await loadSchedule();
    }
    catch (error) {
        showMessage("scheduleStatus", "تعذر حفظ الدوام: " + portalErrorMessage(error));
    }
    finally {
        button.disabled = false;
    }
}
function statusArabic(status) {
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
function updateStatistics(data) {
    const completed = (data || []).filter((item) => item.status === "completed");
    document.getElementById("completedVisits").textContent =
        completed.length.toLocaleString("en-US");
    const revenue = document.getElementById("totalRevenue");
    if (doctorFee === null || doctorFee === undefined || doctorFee === "")
        revenue.textContent = "غير محدد";
    else
        revenue.textContent =
            (completed.length * Number(doctorFee)).toLocaleString("en-US") + " د.ع";
}
function medicalSection(panel, title) {
    const section = document.createElement("section");
    const heading = document.createElement("h4");
    heading.textContent = title;
    section.append(heading);
    panel.append(section);
    return section;
}
function medicalText(section, value) {
    const paragraph = document.createElement("p");
    paragraph.style.whiteSpace = "pre-wrap";
    paragraph.style.overflowWrap = "anywhere";
    paragraph.textContent = value;
    section.append(paragraph);
}
async function showPatientHistory(section, patientId) {
    const { data, error } = await db
        .from("patient_medical_history")
        .select("chronic_conditions,current_complaints")
        .eq("patient_id", patientId)
        .maybeSingle();
    if (error)
        throw error;
    const chronic = medicalSection(section, "الأمراض المزمنة");
    medicalText(chronic, data?.chronic_conditions?.trim() || "لم يدوّن المراجع أمراضاً مزمنة.");
    const complaints = medicalSection(section, "الأعراض والشكاوى الحالية");
    medicalText(complaints, data?.current_complaints?.trim() ||
        "لم يدوّن المراجع أعراضاً أو شكاوى حالية.");
}
async function showPatientReports(section, patientId) {
    const { data, error } = await db
        .from("patient_medical_records")
        .select("title,record_date,file_name,file_path")
        .eq("patient_id", patientId)
        .order("record_date", { ascending: false });
    if (error)
        throw error;
    if (!data?.length) {
        medicalText(section, "لم يرفق المراجع تقارير طبية.");
        return;
    }
    for (const record of data) {
        const row = document.createElement("p");
        const label = [record.title || record.file_name, record.record_date]
            .filter(Boolean)
            .join(" · ");
        const { data: signed, error: signError } = await db.storage
            .from("patient-medical-records")
            .createSignedUrl(record.file_path, 300);
        if (signError || !signed?.signedUrl) {
            row.textContent = label + " — تعذر فتح الملف";
        }
        else {
            const link = document.createElement("a");
            link.href = signed.signedUrl;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = label;
            row.append(link);
        }
        section.append(row);
    }
}
function addBalsamMedicalRecordsButton(card, patientId) {
    if (!patientId)
        return;
    const button = makeActionButton("عرض سجل المراجع", "secondary", () => {
        const existing = card.querySelector(".patient-records-panel");
        if (existing) {
            existing.remove();
            button.textContent = "عرض سجل المراجع";
            button.setAttribute("aria-expanded", "false");
            return;
        }
        const panel = document.createElement("div");
        panel.className = "status patient-records-panel";
        card.append(panel);
        button.textContent = "إخفاء سجل المراجع";
        button.setAttribute("aria-expanded", "true");
        const history = medicalSection(panel, "التاريخ الطبي");
        const reports = medicalSection(panel, "التقارير المرفقة");
        showPatientHistory(history, patientId).catch(() => medicalText(history, "تعذر تحميل التاريخ الطبي. أعد فتح السجل للمحاولة مجدداً."));
        showPatientReports(reports, patientId).catch(() => medicalText(reports, "تعذر تحميل التقارير. أعد فتح السجل للمحاولة مجدداً."));
    });
    button.setAttribute("aria-expanded", "false");
    card.append(button);
}
function scheduleInput(id) {
    const input = document.getElementById(id);
    if (!(input instanceof HTMLInputElement))
        throw new Error("تعذر قراءة حقل الدوام");
    return input;
}
