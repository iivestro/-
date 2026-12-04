"use strict";
// Disabled unless the environment explicitly enables this gateway.
const HADER_SERVICE_PATHS = Object.freeze({
    patient_visit_action: "/v1/visit-services",
    home_service_directory: "/v1/home-services/directory",
    book_rep_visit: "/v1/representatives",
    doctor_create_rep_visit_slot: "/v1/representatives",
    doctor_rep_appointment_details_v2: "/v1/representatives",
    doctor_update_rep_appointment: "/v1/representatives",
    medical_history: "/v1/medical/history",
    medical_records: "/v1/medical/records",
    emergency_doctor: "/v1/emergency/doctor",
    home_service_book_location: "/v1/home-services/patient",
    home_service_accept: "/v1/home-services/patient",
    home_service_accept_saved: "/v1/home-services/patient",
    home_service_patient_queue_positions: "/v1/home-services/patient",
    home_service_progress: "/v1/home-services/provider",
    home_service_provider_requests_v2: "/v1/home-services/provider",
    home_service_publish_results: "/v1/home-services/provider",
});
function haderServiceUrl(service) {
    return ["/v1/home-services/patient", "/v1/home-services/provider"].includes(HADER_SERVICE_PATHS[service])
        ? globalThis.HADER_SUPABASE_CONFIG?.homeApiUrl
        : globalThis.HADER_SUPABASE_CONFIG?.servicesApiUrl;
}
function haderServicesConfigured() {
    return Boolean(globalThis.HADER_SUPABASE_CONFIG?.servicesApiUrl);
}
async function haderServiceRequest(client, service, payload) {
    if (!Object.hasOwn(HADER_SERVICE_PATHS, service))
        return {
            data: null,
            error: { code: "22023", message: "تعذر تنفيذ الطلب." },
        };
    try {
        const base = new URL(haderServiceUrl(service) || "");
        if (base.protocol !== "https:" ||
            base.username ||
            base.password ||
            base.search ||
            base.hash ||
            base.pathname !== "/")
            throw Error("invalid_gateway");
        const { data: { session }, error, } = await client.auth.getSession();
        if (error || !session?.access_token)
            return {
                data: null,
                error: { code: "42501", message: "انتهت جلسة الدخول." },
            };
        const response = await fetch(new URL(HADER_SERVICE_PATHS[service], base), {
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
        if (!response.ok)
            return {
                data: null,
                error: {
                    code: [401, 403].includes(response.status)
                        ? "42501"
                        : [400, 409, 422, 429].includes(response.status)
                            ? "22023"
                            : "unavailable",
                    message: response.status === 401
                        ? "انتهت جلسة الدخول. سجّل الدخول مجدداً."
                        : "تعذر تنفيذ الطلب. تحقق من حسابك وحالة الطلب.",
                },
            };
        const result = await response.json();
        if (result?.success !== true || !Object.hasOwn(result, "data"))
            throw Error("invalid_response");
        return { data: result.data, error: null };
    }
    catch {
        return {
            data: null,
            error: {
                code: "unavailable",
                message: "تعذر تأكيد العملية. حدّث القائمة قبل إعادة المحاولة.",
            },
        };
    }
}
async function haderServiceRpc(client, rpc, args = {}) {
    if (!Object.hasOwn(HADER_SERVICE_PATHS, rpc) ||
        ["medical_history", "medical_records", "emergency_doctor"].includes(rpc))
        return {
            data: null,
            error: { code: "22023", message: "تعذر تنفيذ الطلب." },
        };
    if (!haderServiceUrl(rpc)) {
        return await client.rpc(rpc, args);
    }
    const payload = rpc === "patient_visit_action"
        ? { action: args.p_action, data: args.p_data }
        : [
            "/v1/representatives",
            "/v1/home-services/patient",
            "/v1/home-services/provider",
        ].includes(HADER_SERVICE_PATHS[rpc])
            ? { action: rpc, data: args }
            : args;
    return haderServiceRequest(client, rpc, payload);
}
