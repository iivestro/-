"use strict";
// Optional Django transport. No write operation or fallback after a configured request.
async function haderReadGateway(client, resource, payload) {
    try {
        if (!["schedules", "appointments"].includes(resource))
            throw Error("invalid_resource");
        const base = new URL(globalThis.HADER_SUPABASE_CONFIG?.readApiUrl ?? "");
        if (base.protocol !== "https:" ||
            base.username ||
            base.password ||
            base.search ||
            base.hash ||
            base.pathname !== "/")
            throw Error("invalid_gateway");
        const { data: { session }, error, } = await client.auth.getSession();
        if (error || !session?.access_token)
            throw Error("unauthorized");
        const response = await fetch(new URL("/v1/read/" + resource, base), {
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
            throw Error("read_failed");
        const result = await response.json();
        if (result?.success !== true || !Array.isArray(result.data))
            throw Error("invalid_response");
        return { data: result.data, error: null };
    }
    catch {
        return {
            data: null,
            error: { message: "تعذر تحميل البيانات. حاول التحديث مرة أخرى." },
        };
    }
}
async function haderLoadAppointmentDashboard(client, kind) {
    if (!["doctor", "center"].includes(kind))
        return { data: null, error: { message: "نوع الخدمة غير صالح." } };
    if (globalThis.HADER_SUPABASE_CONFIG?.readApiUrl)
        return haderReadGateway(client, "appointments", { kind });
    return client.rpc(kind === "center"
        ? "center_appointment_dashboard_data"
        : "independent_doctor_appointment_dashboard_data");
}
async function haderReadDoctorSchedules(client, kind, id) {
    if (!["doctor", "center"].includes(kind))
        return { data: null, error: { message: "نوع الخدمة غير صالح." } };
    if (globalThis.HADER_SUPABASE_CONFIG?.readApiUrl) {
        const result = await haderReadGateway(client, "schedules", {
            kind,
            doctor_id: id,
        });
        return result.error
            ? result
            : {
                data: kind === "center"
                    ? result.data.filter((row) => row.is_available === true)
                    : result.data,
                error: null,
            };
    }
    const table = kind === "center" ? "center_doctor_schedules" : "doctor_schedules";
    let query = client
        .from(table)
        .select("day_of_week,start_time,end_time,is_available,unlimited_daily,max_daily_patients")
        .eq(kind === "center" ? "center_doctor_id" : "doctor_id", id);
    if (kind === "center")
        query = query.eq("is_available", true);
    return await query;
}
