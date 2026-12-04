declare function haderServiceRpc<K extends keyof ServiceResults>(
  client: Client,
  name: K,
  args?: Record<string, unknown>,
): Promise<PortalResult<ServiceResults[K]>>;
declare function haderServiceRequest(
  client: Client,
  flag: "servicesApiUrl",
  path: "/v1/emergency/doctor",
  payload: Record<string, unknown>,
): Promise<PortalResult<DoctorChatResponse> | null>;
declare function haderLoadAppointmentDashboard(
  client: Client,
  kind: "center" | "doctor",
): Promise<PortalResult<BookingRow[]>>;
declare function haderDecideBooking(
  client: Client,
  kind: "center" | "doctor",
  args: {
    p_appointment_id: string;
    p_action: string;
    p_appointment_at: string | null;
    p_rejection_reason: string | null;
  },
): Promise<PortalResult<{ success: boolean }>>;
declare function haderReadDoctorSchedules(
  client: Client,
  kind: "center" | "doctor",
  id: string,
): Promise<PortalResult<ScheduleRow[]>>;
declare function haderCreateBooking(
  client: Client,
  kind: "center" | "doctor",
  patient: string,
  doctor: string,
  center: string | null,
  date: string,
  notes: string,
): Promise<PortalResult<{ success?: boolean } | null>>;
declare function haderMedicalHistory(
  client: Client,
  action: "read" | "save",
  patient: string,
  chronic?: string,
  complaints?: string,
): Promise<
  PortalResult<{
    chronic_conditions: string;
    current_complaints: string;
    updated_at: string | null;
  } | null>
>;
