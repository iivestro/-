interface AdminPatient {
  id: string;
  full_name: string | null;
  age: number | null;
  governorate: string | null;
  role: string;
  approval_status: string;
  created_at: string;
  phone?: string;
}
interface AdminBooking {
  id: string;
  patient_id: string;
  requested_date: string;
  appointment_at: string | null;
  status: string;
  center_name?: string;
  patient?: { full_name?: string; phone?: string };
  doctor?: {
    profile?: { full_name?: string };
    specialty?: { name_ar?: string };
  };
}
interface AdminDoctor extends Omit<DirectoryDoctor, "profiles"> {
  clinic_id: string;
  admin_is_active: boolean;
  subscription_started_at: string | null;
  subscription_expires_at: string | null;
  profile?: { full_name?: string; phone?: string };
}
interface AdminRepresentative {
  profile_id: string;
  created_at: string;
  status: string;
  employer_name: string;
  employer_type: string;
  phone?: string;
  subscription_started_at: string | null;
  subscription_expires_at: string | null;
  profile: { full_name?: string; governorate?: string; created_at?: string };
}
interface ManagedCenter extends MedicalCenter {
  created_at: string;
  image_url: string | null;
  last_payment_at: string | null;
  subscription_started_at: string | null;
  subscription_expires_at: string | null;
}
interface ManagedCenterDoctor extends CenterDoctor {
  center_id: string;
  phone: string;
  bio: string | null;
  photo_url: string | null;
}
interface Window {
  loadMedicalCenters?: () => Promise<void>;
  mcChooseCenter: (id: string) => void;
  mcToggleCenter: (id: string) => void;
  mcRenewCenter: (id: string) => void;
  mcToggleCenterDoctor: (id: string) => void;
  mcEditCenterDoctor: (id: string) => void;
  mcDeleteCenterDoctor: (id: string) => void;
  rpZEAWYtiB6bJ16NuLbGCc6CZ6jJdKfb63: (id: string) => void;
}

const SUPABASE_URL = HADER_SUPABASE_CONFIG.url;
const SUPABASE_KEY = HADER_SUPABASE_CONFIG.publishableKey;
const CREATE_DOCTOR_URL = SUPABASE_URL + "/functions/v1/admin-create-doctor";
const CREATE_CENTER_DOCTOR_URL =
  SUPABASE_URL + "/functions/v1/admin-create-center-doctor";
const EMERGENCY_DOCTOR_URL =
  SUPABASE_URL + "/functions/v1/admin-manage-emergency-doctor";
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let patientList: AdminPatient[] = [];
let appointmentList: AdminBooking[] = [];
let managedDoctors: AdminDoctor[] = [];
let managedRepresentatives: AdminRepresentative[] = [];
let bookingsRefreshTimer: number | null = null;
let chartData: Record<
  "patients" | "appointments" | "doctors",
  { created_at: string }[]
> = { patients: [], appointments: [], doctors: [] };
let emergencyDoctorAccount: { is_active: boolean; profile_id: string } | null =
  null;

function setText(id: string, value: string | number) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(value ?? "");
}

let selectedDoctorPhoto: File | null = null,
  doctorPhotoPreviewUrl: string | null = null;
document.getElementById("doctorPhoto").addEventListener("change", (event) => {
  if (!(event.target instanceof HTMLInputElement)) return;
  const file = event.target.files?.[0] || null;
  const preview = document.getElementById("doctorPhotoPreview");
  const info = document.getElementById("doctorPhotoInfo");
  selectedDoctorPhoto = null;
  if (doctorPhotoPreviewUrl) {
    URL.revokeObjectURL(doctorPhotoPreviewUrl);
    doctorPhotoPreviewUrl = null;
  }
  if (!file) {
    info.textContent = "ستظهر معاينة الصورة المختارة هنا.";
    return;
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    event.target.value = "";
    info.textContent = "صيغة الملف غير مدعومة. اختر JPG أو PNG أو WebP.";
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    event.target.value = "";
    info.textContent = "حجم الصورة أكبر من 5 ميغابايت.";
    return;
  }
  selectedDoctorPhoto = file;
  doctorPhotoPreviewUrl = URL.createObjectURL(file);
  preview.src = doctorPhotoPreviewUrl;
  info.textContent =
    file.name + " — " + (file.size / 1024 / 1024).toFixed(2) + " MB";
});

async function uploadNewDoctorPhoto(profileId: string, file: File) {
  if (!profileId)
    throw new Error("لم يتم العثور على معرّف الطبيب لربط الصورة.");
  const { data: doctor, error: doctorError } = await db
    .from("doctors")
    .select("id")
    .eq("profile_id", profileId)
    .single();
  if (doctorError || !doctor?.id)
    throw new Error("تعذر العثور على سجل الطبيب لرفع الصورة.");
  const ext =
    file.type === "image/png"
      ? "png"
      : file.type === "image/webp"
        ? "webp"
        : "jpg";
  const path = doctor.id + "/" + Date.now() + "." + ext;
  const { error: uploadError } = await db.storage
    .from("doctor-photos")
    .upload(path, file, {
      upsert: false,
      contentType: file.type,
      cacheControl: "3600",
    });
  if (uploadError) throw new Error(uploadError.message);
  const { data: publicData } = db.storage
    .from("doctor-photos")
    .getPublicUrl(path);
  const photoUrl = publicData?.publicUrl;
  if (!photoUrl) {
    await db.storage.from("doctor-photos").remove([path]);
    throw new Error("تعذر استخراج رابط الصورة.");
  }
  const { error: updateError } = await db
    .from("doctors")
    .update({ photo_url: photoUrl })
    .eq("id", doctor.id);
  if (updateError) {
    await db.storage.from("doctor-photos").remove([path]);
    throw new Error(updateError.message);
  }
}

function escapeHTML(value: unknown) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char] ?? char,
  );
}

async function verifyAdmin(user: User) {
  const { data, error } = await db
    .from("profiles")
    .select("role,approval_status")
    .eq("id", user.id)
    .single();
  return (
    !error && data?.role === "admin" && data?.approval_status === "approved"
  );
}

async function login() {
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  setText("error", "");
  if (!email || !password) {
    setText("error", "أدخل البريد الإلكتروني وكلمة المرور.");
    return;
  }
  const btn = document.getElementById("loginButton");
  btn.disabled = true;
  try {
    const { data, error } = await db.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
    if (!(await verifyAdmin(data.user))) {
      await db.auth.signOut();
      throw new Error("هذا الحساب لا يملك صلاحية المدير.");
    }
    await showDashboard(data.user);
  } catch (e) {
    setText("error", portalErrorMessage(e) || "تعذر تسجيل الدخول.");
  } finally {
    btn.disabled = false;
  }
}

async function showDashboard(user: User) {
  document.getElementById("login").classList.add("hidden");
  document.getElementById("dashboard").classList.remove("hidden");
  document.getElementById("topActions").classList.remove("hidden");
  // Start with the visible dashboard only; load large tables when their section opens.
  await refreshDashboard();
  if (bookingsRefreshTimer) clearInterval(bookingsRefreshTimer);
  bookingsRefreshTimer = setInterval(async () => {
    if (document.hidden) return;
    const jobs = [];
    const home = document.getElementById("homeSection");
    const bookings = document.getElementById("bookingsSection");
    if (home && !home.classList.contains("hidden"))
      jobs.push(refreshDashboard());
    if (bookings && !bookings.classList.contains("hidden"))
      jobs.push(loadAppointments());
    if (jobs.length) await Promise.all(jobs);
  }, 30000);
}

/* تم إصلاح التنقل: صفحة المراكز تدخل ضمن الأقسام التي يتم إخفاؤها */
function showSection(id: string, button?: HTMLElement) {
  [
    "homeSection",
    "patientsSection",
    "bookingsSection",
    "doctorsSection",
    "manageDoctorsSection",
    "representativesSection",
    "emergencyDoctorSection",
    "medicalCentersAdminSection",
  ].forEach((x) => {
    const section = document.getElementById(x);
    if (section) section.classList.add("hidden");
  });

  const target = document.getElementById(id);
  if (target) target.classList.remove("hidden");

  document
    .querySelectorAll(".side-link")
    .forEach((b) => b.classList.remove("active"));
  if (button) button.classList.add("active");

  if (id === "homeSection") renderCharts();
  if (id === "patientsSection") loadBalsams();
  if (id === "bookingsSection") loadAppointments();
  if (id === "doctorsSection") loadDoctorOptions();
  if (id === "manageDoctorsSection") loadDoctors();
  if (id === "representativesSection") loadRepresentatives();
  if (id === "emergencyDoctorSection") loadEmergencyDoctor();
  if (id === "medicalCentersAdminSection") window.loadMedicalCenters?.();
}

function dateKey(value: string | Date) {
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function last30Days() {
  const days = [],
    today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = 29; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    days.push(dateKey(d));
  }
  return days;
}

function buildSeries(rows: { created_at: string }[], days: string[]) {
  const counts: Record<string, number> = {};
  days.forEach((d) => (counts[d] = 0));
  (rows || []).forEach((row) => {
    if (!row.created_at) return;
    const key = dateKey(row.created_at);
    if (Object.prototype.hasOwnProperty.call(counts, key))
      counts[key] = (counts[key] ?? 0) + 1;
  });
  return days.map((d) => counts[d] ?? 0);
}

function drawLineChart(canvasId: string, labels: string[], values: number[]) {
  const canvas = document.getElementById(canvasId);
  if (!(canvas instanceof HTMLCanvasElement)) return;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = rect.width * ratio;
  canvas.height = rect.height * ratio;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const w = rect.width,
    h = rect.height;
  const pad = { top: 20, right: 38, bottom: 38, left: 38 };
  const cw = w - pad.left - pad.right,
    ch = h - pad.top - pad.bottom;
  const max = Math.max(4, ...values),
    step = Math.ceil(max / 4),
    top = step * 4;
  ctx.clearRect(0, 0, w, h);
  ctx.font = "11px Arial";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.strokeStyle = "#cceeff";
  ctx.fillStyle = "#668397";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + ch - (i / 4) * ch;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    ctx.fillText(String(i * step), pad.left - 8, y);
  }
  const xAt = (i: number) =>
    pad.left + (i / Math.max(1, values.length - 1)) * cw;
  const yAt = (v: number) => pad.top + ch - (v / top) * ch;
  ctx.strokeStyle = "#0284c7";
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  values.forEach((v, i) => {
    const x = xAt(i),
      y = yAt(v);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  values.forEach((v, i) => {
    ctx.beginPath();
    ctx.arc(xAt(i), yAt(v), 3.2, 0, Math.PI * 2);
    ctx.fillStyle = "#38bdf8";
    ctx.fill();
  });
  ctx.fillStyle = "#668397";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  [0, 7, 14, 21, 29].forEach((i) =>
    ctx.fillText(labels[i]?.slice(5) ?? "", xAt(i), h - pad.bottom + 12),
  );
}

function renderCharts() {
  const days = last30Days();
  drawLineChart("patientsChart", days, buildSeries(chartData.patients, days));
  drawLineChart(
    "appointmentsChart",
    days,
    buildSeries(chartData.appointments, days),
  );
  drawLineChart("doctorsChart", days, buildSeries(chartData.doctors, days));
}

async function refreshAll() {
  const visible = (id: string) => {
    const section = document.getElementById(id);
    return Boolean(section && !section.classList.contains("hidden"));
  };
  const jobs = [refreshDashboard()];
  if (visible("patientsSection")) jobs.push(loadBalsams());
  if (visible("bookingsSection")) jobs.push(loadAppointments());
  if (visible("doctorsSection")) jobs.push(loadDoctorOptions());
  if (visible("manageDoctorsSection")) jobs.push(loadDoctors());
  if (visible("representativesSection")) jobs.push(loadRepresentatives());
  if (visible("emergencyDoctorSection")) jobs.push(loadEmergencyDoctor());
  if (visible("medicalCentersAdminSection") && window.loadMedicalCenters)
    jobs.push(window.loadMedicalCenters());
  await Promise.all(jobs);
}
async function refreshDashboard() {
  setText("dashboardError", "");
  const ids = [
    "totalBalsams",
    "bookedBalsams",
    "totalDoctors",
    "totalAppointments",
  ];
  ids.forEach((id) => setText(id, "..."));
  try {
    const [patients, doctors, appointments] = await Promise.all([
      db.from("profiles").select("id,created_at").eq("role", "patient"),
      db.from("profiles").select("id,created_at").eq("role", "doctor"),
      db.from("appointments").select("id,patient_id,created_at"),
    ]);
    if (patients.error) throw new Error("المراجعون: " + patients.error.message);
    if (doctors.error) throw new Error("الأطباء: " + doctors.error.message);
    if (appointments.error)
      throw new Error("الحجوزات: " + appointments.error.message);
    const patientRows = patients.data || [],
      doctorRows = doctors.data || [],
      appointmentRows = appointments.data || [];
    const booked = new Set(
      appointmentRows.map((a) => a.patient_id).filter(Boolean),
    );
    setText("totalBalsams", patientRows.length);
    setText("bookedBalsams", booked.size);
    setText("totalDoctors", doctorRows.length);
    setText("totalAppointments", appointmentRows.length);
    chartData = {
      patients: patientRows,
      doctors: doctorRows,
      appointments: appointmentRows,
    };
    renderCharts();
  } catch (e) {
    setText("dashboardError", "تعذر تحميل المؤشرات: " + portalErrorMessage(e));
    ids.forEach((id) => setText(id, "—"));
  }
}
