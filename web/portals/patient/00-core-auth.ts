const SUPABASE_URL = HADER_SUPABASE_CONFIG.url;
const SUPABASE_KEY = HADER_SUPABASE_CONFIG.publishableKey;
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const el = <K extends keyof PageElements>(id: K) => document.getElementById(id);

const patientState: {
  selectedDoctor: Pick<DirectoryDoctor, "id"> | null;
  selectedCenterDoctor: DirectoryCenterDoctor | null;
  selectedSchedules: ScheduleRow[];
  currentCenterId: string | null;
  patientLocation: Coordinates | null;
  medicalCentersCache: DirectoryCenter[];
  previousView: string;
  portalRefreshBusy: boolean;
  currentPatientId: string;
  currentPatientName: string;
  patientEmergencyChatId: string;
  patientEmergencyAccessToken: string;
  patientEmergencyPoll: number | null;
  patientEmergencyBusy: boolean;
  patientEmergencyRefreshBusy: boolean;
  patientEmergencyPreviewUrl: string;
  patientEmergencyMessagesSignature: string;
} = {
  selectedDoctor: null,
  selectedCenterDoctor: null,
  selectedSchedules: [],
  currentCenterId: null,
  patientLocation: null,
  medicalCentersCache: [],
  previousView: "portals",
  portalRefreshBusy: false,
  currentPatientId: "",
  currentPatientName: "",
  patientEmergencyChatId: "",
  patientEmergencyAccessToken: "",
  patientEmergencyPoll: null,
  patientEmergencyBusy: false,
  patientEmergencyRefreshBusy: false,
  patientEmergencyPreviewUrl: "",
  patientEmergencyMessagesSignature: "",
};

const DEFAULT_DOCTOR_PHOTO =
  "data:image/svg+xml;charset=UTF-8," +
  encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160">
<rect width="160" height="160" rx="22" fill="#eaf8ff"/>
<circle cx="80" cy="57" r="29" fill="#38bce8"/>
<path d="M25 150c5-39 25-58 55-58s50 19 55 58" fill="#38bce8"/>
</svg>`);

function message(t: string) {
  el("message").textContent = t;
}

function showAuthTab(tab: string) {
  const signup = tab === "signup";
  el("signupPanel").classList.toggle("hidden", !signup);
  el("loginPanel").classList.toggle("hidden", signup);
  el("signupTab").classList.toggle("secondary", !signup);
  el("loginTab").classList.toggle("secondary", signup);
  message("");
}

async function patientAuthRequest(payload: Record<string, unknown>) {
  const { data, error } = await db.functions.invoke("patient-auth", {
    body: payload,
  });
  if (error) {
    let details = "";
    try {
      details = (await error.context?.json())?.error || "";
    } catch {}
    throw new Error(details || "تعذر إكمال الطلب. حاول مرة أخرى.");
  }
  if (!data?.session) throw new Error(data?.error || "تعذر إنشاء جلسة الدخول.");
  const { error: sessionError } = await db.auth.setSession(data.session);
  if (sessionError)
    throw new Error("تم إنشاء الحساب لكن تعذر فتح الجلسة. حاول تسجيل الدخول.");
}

function normalizeIraqiPhone(value: string) {
  let digits = String(value || "").replace(/\D/g, "");
  if (/^9647\d{9}$/.test(digits)) digits = "0" + digits.slice(3);
  return /^07\d{9}$/.test(digits) ? digits : "";
}

async function signup() {
  const full_name = el("name").value.trim().replace(/\s+/g, " ");
  const phone = normalizeIraqiPhone(el("phone").value);
  const age = Number(el("age").value);
  const governorate = el("governorate").value;
  const password = el("signupPassword").value;

  if (
    full_name.length < 2 ||
    !phone ||
    !age ||
    age < 1 ||
    age > 120 ||
    !governorate ||
    password.length < 8
  ) {
    message(
      "أكمل الاسم ورقم الهاتف العراقي الصحيح والعمر والمحافظة، واجعل كلمة المرور 8 أحرف على الأقل.",
    );
    return;
  }

  message("جاري إنشاء الحساب...");
  try {
    await patientAuthRequest({
      mode: "signup",
      full_name,
      phone,
      age,
      governorate,
      password,
    });
    await loadAccount();
  } catch (error) {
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
  } catch (error) {
    message(portalErrorMessage(error) || "الاسم أو كلمة المرور غير صحيحة.");
  }
}

async function loadAccount() {
  haderSetApproved(false);
  // Use the cached browser session to avoid an extra Auth round trip.
  // The following profiles query still verifies role and approval under RLS.
  const {
    data: { session },
    error: sessionError,
  } = await db.auth.getSession();
  const user = session?.user;
  if (sessionError || !user) return;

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
  patientState.currentPatientId = user.id;
  patientState.currentPatientName = profile.full_name || "المراجع";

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
  haderSetApproved(true);
  el("portalChoices").classList.remove("hidden");
  el("myBookingsButton").classList.remove("hidden");
  await loadMyAppointments();
}
