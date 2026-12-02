"use strict";
// Explicit, optional caller-scoped transport. No fallback after attempted request.
type ServiceFlag = "servicesApiUrl" | "homeApiUrl" | "adminApiUrl";
const HADER_SERVICE_ROUTES: Readonly<
  Record<string, [ServiceFlag, string, string?]>
> = Object.freeze({
  patient_visit_action: ["servicesApiUrl", "/v1/visit-services", "visit"],
  home_service_directory: [
    "servicesApiUrl",
    "/v1/home-services/directory",
    "empty",
  ],
  book_rep_visit: ["servicesApiUrl", "/v1/representatives"],
  doctor_create_rep_visit_slot: ["servicesApiUrl", "/v1/representatives"],
  doctor_rep_appointment_details_v2: ["servicesApiUrl", "/v1/representatives"],
  doctor_update_rep_appointment: ["servicesApiUrl", "/v1/representatives"],
  home_service_book_location: ["homeApiUrl", "/v1/home-services/patient"],
  home_service_accept: ["homeApiUrl", "/v1/home-services/patient"],
  home_service_accept_saved: ["homeApiUrl", "/v1/home-services/patient"],
  home_service_patient_queue_positions: [
    "homeApiUrl",
    "/v1/home-services/patient",
  ],
  home_service_progress: ["homeApiUrl", "/v1/home-services/provider"],
  home_service_provider_requests_v2: [
    "homeApiUrl",
    "/v1/home-services/provider",
  ],
  home_service_publish_results: ["homeApiUrl", "/v1/home-services/provider"],
  admin_get_profile_phones: ["adminApiUrl", "/v1/admin/actions"],
  admin_update_profile_phone: ["adminApiUrl", "/v1/admin/actions"],
  admin_set_representative_status: ["adminApiUrl", "/v1/admin/actions"],
  admin_renew_representative_subscription: ["adminApiUrl", "/v1/admin/actions"],
  admin_renew_clinical_subscription: ["adminApiUrl", "/v1/admin/actions"],
  home_service_renew: ["adminApiUrl", "/v1/admin/actions"],
});
const HADER_SERVICE_ENDPOINTS = Object.freeze({
  servicesApiUrl: [
    "/v1/visit-services",
    "/v1/home-services/directory",
    "/v1/representatives",
    "/v1/medical/history",
    "/v1/emergency/doctor",
  ],
  homeApiUrl: ["/v1/home-services/patient", "/v1/home-services/provider"],
  adminApiUrl: ["/v1/admin/actions"],
});
async function haderServiceRequest(
  client: Client,
  flag: ServiceFlag,
  path: string,
  payload: Record<string, unknown>,
) {
  if (
    !Object.hasOwn(HADER_SERVICE_ENDPOINTS, flag) ||
    !HADER_SERVICE_ENDPOINTS[flag].includes(path)
  )
    return { data: null, error: { message: "مسار الخدمة غير صالح." } };
  const configured = globalThis.HADER_SUPABASE_CONFIG?.[flag];
  if (!configured) return null;
  try {
    const base = new URL(configured);
    if (
      base.protocol !== "https:" ||
      base.username ||
      base.password ||
      base.search ||
      base.hash ||
      base.pathname !== "/"
    )
      throw Error("invalid_gateway");
    const {
      data: { session },
      error,
    } = await client.auth.getSession();
    if (error || !session?.access_token) throw Error("unauthorized");
    const response = await fetch(new URL(path, base), {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      credentials: "omit",
      headers: {
        Authorization: "Bearer " + session.access_token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw Error("service_failed");
    const result = await response.json();
    if (result?.success !== true || !Object.hasOwn(result, "data"))
      throw Error("invalid_response");
    return { data: result.data, error: null };
  } catch {
    return {
      data: null,
      error: {
        message: "تعذر تأكيد العملية. حدّث البيانات قبل إعادة المحاولة.",
      },
    };
  }
}
async function haderServiceRpc(
  client: Client,
  name: string,
  args?: Record<string, unknown>,
) {
  const route = HADER_SERVICE_ROUTES[name];
  if (!route || !Object.hasOwn(HADER_SERVICE_ROUTES, name))
    return { data: null, error: { message: "الخدمة غير مدعومة." } };
  const [flag, path, shape] = route;
  if (!globalThis.HADER_SUPABASE_CONFIG?.[flag])
    return args === undefined ? client.rpc(name) : client.rpc(name, args);
  const payload =
    shape === "visit"
      ? { action: args?.p_action, data: args?.p_data }
      : shape === "empty"
        ? {}
        : { action: name, data: args ?? {} };
  return haderServiceRequest(client, flag, path, payload);
}
async function haderMedicalHistory(
  client: Client,
  action: string,
  userId: string,
  chronic?: string,
  complaints?: string,
) {
  if (!["read", "save"].includes(action))
    return { data: null, error: { message: "عملية غير صالحة." } };
  const remote = await haderServiceRequest(
    client,
    "servicesApiUrl",
    "/v1/medical/history",
    action === "read"
      ? { action }
      : { action, chronic_conditions: chronic, current_complaints: complaints },
  );
  if (remote !== null) return remote;
  if (action === "read")
    return client
      .from("patient_medical_history")
      .select("chronic_conditions,current_complaints,updated_at")
      .eq("patient_id", userId)
      .maybeSingle();
  return client
    .from("patient_medical_history")
    .upsert(
      {
        patient_id: userId,
        chronic_conditions: chronic,
        current_complaints: complaints,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "patient_id" },
    );
}
