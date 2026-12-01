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
  "book_rep_visit": [
    "servicesApiUrl",
    "/v1/representatives"
  ],
  "doctor_create_rep_visit_slot": [
    "servicesApiUrl",
    "/v1/representatives"
  ],
  "doctor_rep_appointment_details_v2": [
    "servicesApiUrl",
    "/v1/representatives"
  ],
  "doctor_update_rep_appointment": [
    "servicesApiUrl",
    "/v1/representatives"
  ],
  "home_service_book_location": [
    "homeApiUrl",
    "/v1/home-services/patient"
  ],
  "home_service_accept": [
    "homeApiUrl",
    "/v1/home-services/patient"
  ],
  "home_service_accept_saved": [
    "homeApiUrl",
    "/v1/home-services/patient"
  ],
  "home_service_patient_queue_positions": [
    "homeApiUrl",
    "/v1/home-services/patient"
  ],
  "home_service_progress": [
    "homeApiUrl",
    "/v1/home-services/provider"
  ],
  "home_service_provider_requests_v2": [
    "homeApiUrl",
    "/v1/home-services/provider"
  ],
  "home_service_publish_results": [
    "homeApiUrl",
    "/v1/home-services/provider"
  ],
  "admin_get_profile_phones": [
    "adminApiUrl",
    "/v1/admin/actions"
  ],
  "admin_update_profile_phone": [
    "adminApiUrl",
    "/v1/admin/actions"
  ],
  "admin_set_representative_status": [
    "adminApiUrl",
    "/v1/admin/actions"
  ],
  "admin_renew_representative_subscription": [
    "adminApiUrl",
    "/v1/admin/actions"
  ],
  "admin_renew_clinical_subscription": [
    "adminApiUrl",
    "/v1/admin/actions"
  ],
  "home_service_renew": [
    "adminApiUrl",
    "/v1/admin/actions"
  ]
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
