"use strict";
function portalErrorMessage(reason) {
    return typeof reason === "object" && reason !== null && "message" in reason
        ? String(reason.message)
        : "";
}
const SUPABASE_URL = HADER_SUPABASE_CONFIG.url;
const SUPABASE_KEY = HADER_SUPABASE_CONFIG.publishableKey;
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const doctorState = {
    currentDoctorId: null,
    currentCenterDoctorId: null,
    isCenterDoctor: false,
    doctorFee: null,
    appointmentsRefreshTimer: null,
    appointmentsLoading: false,
    repManagementLoading: false,
};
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
    if (!allowed.includes(name) || (name === "reps" && doctorState.isCenterDoctor))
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
    doctorState.currentCenterDoctorId = null;
    doctorState.isCenterDoctor = false;
    if (doctorState.appointmentsRefreshTimer) {
        clearInterval(doctorState.appointmentsRefreshTimer);
        doctorState.appointmentsRefreshTimer = null;
    }
    doctorState.currentDoctorId = null;
    doctorState.doctorFee = null;
    doctorState.appointmentsLoading = false;
    doctorState.repManagementLoading = false;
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
    if (doctorState.appointmentsRefreshTimer)
        clearInterval(doctorState.appointmentsRefreshTimer);
    doctorState.appointmentsRefreshTimer = setInterval(() => {
        if (doctorState.currentDoctorId || doctorState.currentCenterDoctorId) {
            loadAppointments().catch(() => console.warn("Appointment refresh failed"));
            loadRepManagement().catch(() => console.warn("Representative refresh failed"));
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
        doctorState.isCenterDoctor = true;
        doctorState.currentCenterDoctorId = centerDoctor.id;
        doctorState.currentDoctorId = null;
        doctorState.doctorFee = centerDoctor.consultation_fee;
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
        doctorState.isCenterDoctor = false;
        doctorState.currentCenterDoctorId = null;
        doctorState.currentDoctorId = doctor.id;
        doctorState.doctorFee = doctor.consultation_fee;
    }
    const { data: privatePhone, error: phoneError } = phoneResult;
    if (phoneError) {
        showMessage("loginStatus", "تعذر تحميل رقم الهاتف الخاص: " + phoneError.message);
        return;
    }
    if (!doctorState.isCenterDoctor)
        doctorState.currentDoctorId = doctor.id;
    doctorState.doctorFee = doctor.consultation_fee;
    const fullName = profile.full_name || "دكتور";
    document.getElementById("welcomeName").textContent = fullName;
    document.getElementById("login").style.display = "none";
    document.getElementById("app").style.display = "block";
    document.getElementById("headerActions").style.display = "flex";
    await Promise.all([
        loadSchedule(),
        loadAppointments(),
        ...(doctorState.isCenterDoctor ? [] : [loadRepManagement()]),
    ]);
    if (doctorState.isCenterDoctor) {
        document.getElementById("panel-reps").style.display = "none";
        document.getElementById("repNavButton").style.display = "none";
        const nav = document.querySelector(".doctor-nav");
        if (nav)
            nav.style.gridTemplateColumns = "repeat(3,minmax(0,1fr))";
        showDoctorPanel("appointments");
    }
    startAppointmentsAutoRefresh();
}
