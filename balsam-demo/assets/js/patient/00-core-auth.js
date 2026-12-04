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
const el = (id) => document.getElementById(id);
let selectedDoctor = null;
let selectedCenterDoctor = null;
let selectedSchedules = [];
let currentCenterId = null;
let patientLocation = null;
let medicalCentersCache = [];
let previousView = "portals";
let portalRefreshBusy = false;
let currentPatientId = "";
let currentPatientName = "";
let patientEmergencyChatId = "";
let patientEmergencyAccessToken = "";
let patientEmergencyPoll = null;
let patientEmergencyBusy = false;
let patientEmergencyRefreshBusy = false;
let patientEmergencyPreviewUrl = "";
let patientEmergencyMessagesSignature = "";
const DEFAULT_DOCTOR_PHOTO = "data:image/svg+xml;charset=UTF-8," +
    encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160">
<rect width="160" height="160" rx="22" fill="#eaf8ff"/>
<circle cx="80" cy="57" r="29" fill="#38bce8"/>
<path d="M25 150c5-39 25-58 55-58s50 19 55 58" fill="#38bce8"/>
</svg>`);
function message(t) {
    el("message").textContent = t;
}
function showAuthTab(tab) {
    const signup = tab === "signup";
    el("signupPanel").classList.toggle("hidden", !signup);
    el("loginPanel").classList.toggle("hidden", signup);
    el("signupTab").classList.toggle("secondary", !signup);
    el("loginTab").classList.toggle("secondary", signup);
    message("");
}
async function patientAuthRequest(payload) {
    const action = payload.mode === "signup" ? "signup" : "lookup";
    const request = { action, username: payload.full_name };
    if (action === "signup")
        Object.assign(request, {
            full_name: payload.full_name,
            age: payload.age,
            governorate: payload.governorate,
            password: payload.password,
        });
    const { data, error } = await db.functions.invoke("patient-username-auth", {
        body: request,
    });
    if (error) {
        let details = "";
        try {
            details = (await error.context?.json())?.error || "";
        }
        catch { }
        throw new Error(details || "تعذر إكمال الطلب في نسخة التدريب.");
    }
    if (data?.error)
        throw new Error(data.error);
    if (!data?.login_email)
        throw new Error("تعذر العثور على حساب التدريب.");
    const { error: signInError } = await db.auth.signInWithPassword({
        email: data.login_email,
        password: payload.password,
    });
    if (signInError)
        throw new Error(action === "signup"
            ? "تم إنشاء الحساب، لكن تعذر تسجيل الدخول. جرّب تسجيل الدخول الآن."
            : "الاسم أو كلمة المرور غير صحيحة.");
}
async function signup() {
    const full_name = el("name").value.trim().replace(/\s+/g, " ");
    const age = Number(el("age").value);
    const governorate = el("governorate").value;
    const password = el("signupPassword").value;
    if (full_name.length < 3 ||
        !age ||
        age < 1 ||
        age > 120 ||
        !governorate ||
        password.length < 10) {
        message("أكمل الاسم والعمر والمحافظة، واجعل كلمة المرور 10 أحرف على الأقل.");
        return;
    }
    message("جاري إنشاء الحساب...");
    try {
        await patientAuthRequest({
            mode: "signup",
            full_name,
            age,
            governorate,
            password,
        });
        await loadAccount();
    }
    catch (error) {
        message(portalErrorMessage(error) || "تعذر إنشاء الحساب. حاول مرة أخرى.");
    }
}
async function login() {
    const full_name = el("loginName").value.trim().replace(/\s+/g, " ");
    const password = el("password").value;
    if (!full_name || !password) {
        message("أدخل الاسم الكامل وكلمة المرور.");
        return;
    }
    message("جاري تسجيل الدخول...");
    try {
        await patientAuthRequest({ mode: "login", full_name, password });
        await loadAccount();
    }
    catch (error) {
        message(portalErrorMessage(error) || "الاسم أو كلمة المرور غير صحيحة.");
    }
}
async function loadAccount() {
    // Use the cached browser session to avoid an extra Auth round trip.
    // The following profiles query still verifies role and approval under RLS.
    const { data: { session }, error: sessionError, } = await db.auth.getSession();
    const user = session?.user;
    if (sessionError || !user)
        return;
    el("portalTopbar").classList.remove("hidden");
    const { data: profile, error } = await db
        .from("profiles")
        .select("full_name,role,approval_status")
        .eq("id", user.id)
        .maybeSingle();
    if (error) {
        el("statusText").textContent = "تعذر قراءة حالة الحساب: " + error.message;
        el("status").classList.remove("hidden");
        return;
    }
    if (!profile) {
        el("auth").classList.add("hidden");
        el("status").classList.remove("hidden");
        el("statusText").textContent =
            "لم يتم العثور على ملف الحساب. يرجى مراجعة الإدارة.";
        return;
    }
    el("auth").classList.add("hidden");
    hideAllViews();
    el("status").classList.remove("hidden");
    if (profile.role !== "patient") {
        el("statusText").textContent = "هذا الحساب ليس حساب مراجع.";
        return;
    }
    currentPatientId = user.id;
    currentPatientName = profile.full_name || "المراجع";
    if (profile.approval_status === "rejected") {
        el("statusText").innerHTML =
            '<div class="status-box status-rejected">تم رفض طلب الحساب. يرجى التواصل مع الإدارة.</div>';
        return;
    }
    if (profile.approval_status !== "approved") {
        el("statusText").innerHTML =
            '<div class="status-box status-pending">مرحباً ' +
                escapeHTML(profile.full_name || "بك") +
                ". حسابك قيد مراجعة الإدارة، وستظهر البوابات بعد الموافقة.</div>";
        return;
    }
    el("status").classList.add("hidden");
    el("portalChoices").classList.remove("hidden");
    el("myBookingsButton").classList.remove("hidden");
    await loadMyAppointments();
}
