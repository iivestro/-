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

const adminState: {
  patientList: AdminPatient[];
  appointmentList: AdminBooking[];
  managedDoctors: AdminDoctor[];
  managedRepresentatives: AdminRepresentative[];
  bookingsRefreshTimer: number | null;
  chartData: Record<
  "patients" | "appointments" | "doctors",
  { created_at: string }[]
>;
  emergencyDoctorAccount: { is_active: boolean; profile_id: string } | null;
} = {
  patientList: [],
  appointmentList: [],
  managedDoctors: [],
  managedRepresentatives: [],
  bookingsRefreshTimer: null,
  chartData: { patients: [], appointments: [], doctors: [] },
  emergencyDoctorAccount: null,
};

function setText(id: string, value: string | number) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(value ?? "");
}

