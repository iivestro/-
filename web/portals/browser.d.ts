declare var HADER_SUPABASE_CONFIG: Readonly<{
  url: string;
  publishableKey: string;
  readApiUrl?: string;
  bookingApiUrl?: string;
  servicesApiUrl?: string;
  adminApiUrl?: string;
  nativeNotifications?: boolean;
  nativeHomeAdmin?: boolean;
  nativeHome?: boolean;
  nativeRepresentative?: boolean;
  nativeVisitServices?: boolean;
  nativeEmergencyDoctor?: boolean;
  homeApiUrl?: string;
  nativeEmergency?: boolean;
}>;
declare var supabase: Pick<
  typeof import("@supabase/supabase-js"),
  "createClient"
>;
interface Window {
  supabase: typeof supabase;
  HaderCreateOffersDialog?: (client: Client, manage: boolean, audience: string) => () => void;
}
type Client = import("@supabase/supabase-js").SupabaseClient;
type Session = import("@supabase/supabase-js").Session;
type User = import("@supabase/supabase-js").User;
type PortalResult<T> =
  | { data: T; error: null }
  | { data: null; error: { message: string } };
interface ServiceResults {
  admin_get_profile_phones: { profile_id: string; phone: string }[];
  admin_set_representative_status: boolean;
}
interface Chat {
  id: string;
  visitor_name: string;
  created_at: string;
  last_message_at?: string | null;
  status: string;
}
interface ChatMessage {
  id: string;
  sender_type: string;
  message: string;
  created_at: string;
  attachment_path?: string;
  attachment_url?: string;
}
interface DoctorChatResponse {
  error?: string;
  message?: string;
  chat?: Chat;
  chats?: Chat[];
  messages?: ChatMessage[];
  doctor_name?: string;
}
interface ServiceResults {
  home_service_renew: unknown;
  book_rep_visit: unknown;
}
interface DirectoryProvider {
  id: string;
  kind: string;
  gender: string | null;
  display_name: string;
  governorate: string;
  phone?: string;
}
interface HomeVisit {
  id: string;
  description: string;
  status: string;
  patient_name: string | null;
  patient_phone: string | null;
  visit_address: string | null;
  latitude: number | null;
  longitude: number | null;
  quoted_price: number | null;
  arrival_time: string | null;
  arrival_date: string | null;
}
interface ServiceResults {
  home_service_progress: unknown;
  home_service_publish_results: unknown;
  home_service_accept: unknown;
  home_service_accept_saved: unknown;
  home_service_book_location: string;
  home_service_directory: DirectoryProvider[];
  home_service_patient_queue_positions: {
    request_id: string;
    queue_position: number;
    patients_ahead: number;
  }[];
  home_service_provider_requests_v2: HomeVisit[];
  patient_visit_action: Record<string, string | number | null>[] | null;
}
interface AppointmentTime {
  date: string;
  time: string;
  iso: string;
}
interface BookingRow {
  appointment_id: string;
  patient_id: string;
  center_id: string | null;
  center_doctor_id: string | null;
  appointment_at: string | null;
  requested_date: string;
  created_at: string;
  appointment_status: string;
  appointment_notes: string | null;
  rejection_reason: string | null;
  patient_name: string | null;
  patient_age: number | null;
  patient_governorate: string | null;
}
interface CenterAppointment {
  id: string;
  center_doctor_id: string | null;
  doctor_id?: string;
  doctor_name?: string;
  patient_name: string | null;
  appointment_at: string | null;
  requested_date: string;
  created_at: string;
  status: string;
  notes: string | null;
  rejection_reason: string | null;
}
interface CenterDoctor {
  id: string;
  doctor_id?: string;
  full_name: string;
  specialty: string;
  qualification: string | null;
  experience_years: number | null;
  consultation_fee: number | null;
  is_active: boolean;
}
interface MedicalCenter {
  id: string;
  name: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  maps_url: string | null;
  is_active: boolean;
}
interface ScheduleRow {
  day_of_week: number;
  start_time: string;
  end_time: string;
  is_available: boolean;
  unlimited_daily: boolean;
  max_daily_patients: number | null;
}
interface RepresentativeVisit {
  appointment_id: string;
  rep_name: string;
  rep_age: number | null;
  employer_name: string;
  employer_type: string;
  governorate: string;
  visit_date: string;
  visit_at: string | null;
  start_time: string;
  end_time: string;
  notes: string | null;
  status: string;
}
interface ServiceResults {
  doctor_create_rep_visit_slot: unknown;
  doctor_update_rep_appointment: unknown;
  doctor_rep_appointment_details_v2: RepresentativeVisit[];
  admin_renew_clinical_subscription: string;
  admin_update_profile_phone: unknown;
  admin_renew_representative_subscription: unknown;
}
interface Coordinates {
  latitude: number;
  longitude: number;
}
interface DirectoryClinic {
  name: string | null;
  address: string | null;
  maps_url: string | null;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
}
interface DirectoryDoctor {
  id: string;
  profile_id: string;
  qualification: string | null;
  experience_years: number | null;
  consultation_fee: number | null;
  bio: string | null;
  photo_url: string | null;
  profiles: { full_name: string; role: string; approval_status: string } | null;
  specialties: { name_ar: string } | null;
  clinics: DirectoryClinic | null;
}
interface DirectoryCenterDoctor extends CenterDoctor {
  center_id: string;
  profile_id: string;
  profiles: { role: string; approval_status: string } | null;
  bio: string | null;
  photo_url: string | null;
}
type DirectoryCenter = Omit<MedicalCenter, "is_active"> & {
  image_url: string | null;
};
interface QueuePosition {
  service_type: string;
  appointment_id: string;
  queue_position: number;
  patients_ahead: number;
}
interface PatientBooking {
  id: string;
  requested_date: string;
  appointment_at: string | null;
  status: string;
  notes: string | null;
  rejection_reason: string | null;
}
interface PatientDoctorBooking extends PatientBooking {
  doctors: { profiles: { full_name: string } | null } | null;
}
interface PatientCenterBooking extends PatientBooking {
  medical_centers: { name: string } | null;
  center_doctors: { full_name: string; specialty: string } | null;
}
declare module "*portal-offers.js?v=3" {
  export function createOffersDialog(
    client: Client,
    manage: boolean,
    audience: string,
  ): () => void;
}
