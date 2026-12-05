const representativeRoute = Object.freeze(["servicesApiUrl", "/v1/representatives"] as const);
const homePatientRoute = Object.freeze(["homeApiUrl", "/v1/home-services/patient"] as const);
const homeProviderRoute = Object.freeze(["homeApiUrl", "/v1/home-services/provider"] as const);
const adminRoute = Object.freeze(["adminApiUrl", "/v1/admin/actions"] as const);

export const serviceRoutes = {
  "patient_visit_action": [
    "servicesApiUrl",
    "/v1/visit-services",
    "visit"
  ],
  "home_service_directory": [
    "servicesApiUrl",
    "/v1/home-services/directory",
    "empty"
  ],
  "book_rep_visit": representativeRoute,
  "doctor_create_rep_visit_slot": representativeRoute,
  "doctor_rep_appointment_details_v2": representativeRoute,
  "doctor_update_rep_appointment": representativeRoute,
  "home_service_book_location": homePatientRoute,
  "home_service_accept": homePatientRoute,
  "home_service_accept_saved": homePatientRoute,
  "home_service_patient_queue_positions": homePatientRoute,
  "home_service_progress": homeProviderRoute,
  "home_service_provider_requests_v2": homeProviderRoute,
  "home_service_publish_results": homeProviderRoute,
  "admin_get_profile_phones": adminRoute,
  "admin_update_profile_phone": adminRoute,
  "admin_set_representative_status": adminRoute,
  "admin_renew_representative_subscription": adminRoute,
  "admin_renew_clinical_subscription": adminRoute,
  "home_service_renew": adminRoute
} as const;
export type ServiceName = keyof typeof serviceRoutes;
export type ServiceFlag = typeof serviceRoutes[ServiceName][0];
export type ServicePath = typeof serviceRoutes[ServiceName][1] | "/v1/medical/history" | "/v1/emergency/doctor";
export type ServiceConfig = Partial<Record<ServiceFlag, string>>;
export function isServiceName(name: string): name is ServiceName {
  return Object.hasOwn(serviceRoutes, name);
}
export function servicePayload(name: ServiceName, args?: Record<string, unknown>): Record<string, unknown> {
  const route = serviceRoutes[name];
  const shape = route.length === 3 ? route[2] : undefined;
  if (shape === "visit") return { action: args?.p_action, data: args?.p_data };
  if (shape === "empty") return {};
  return { action: name, data: args ?? {} };
}
