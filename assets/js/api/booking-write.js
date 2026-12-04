"use strict";
// Optional gateway for writes; never retry via Supabase after a gateway attempt.
// Existing calls remain unchanged until the portal is explicitly wired and enabled.
async function haderBookingWriteGateway(client, path, payload) {
    const configured = globalThis.HADER_SUPABASE_CONFIG?.bookingApiUrl;
    if (!configured)
        return null;
    try {
        if (!["/v1/bookings", "/v1/bookings/decision"].includes(path))
            throw Error("invalid_route");
        const base = new URL(configured);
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
        if (!response.ok)
            throw Error("booking_failed");
        const result = await response.json();
        if (result?.success !== true)
            throw Error("invalid_response");
        return { data: result, error: null };
    }
    catch {
        return {
            data: null,
            error: {
                message: "تعذر تأكيد العملية. حدّث حجوزاتك قبل إعادة المحاولة.",
            },
        };
    }
}
async function haderCreateBooking(client, kind, userId, doctorId, centerId, date, notes) {
    if (!["doctor", "center"].includes(kind))
        return { data: null, error: { message: "نوع الخدمة غير صالح." } };
    const remote = await haderBookingWriteGateway(client, "/v1/bookings", {
        kind,
        doctor_id: doctorId,
        ...(kind === "center" ? { center_id: centerId } : {}),
        requested_date: date,
        notes: notes || null,
    });
    if (remote !== null)
        return remote;
    if (kind === "center")
        return client.from("center_appointments").insert({
            patient_id: userId,
            center_id: centerId,
            center_doctor_id: doctorId,
            requested_date: date,
            appointment_at: null,
            status: "pending",
            notes: notes || null,
        });
    return client.rpc("patient_request_doctor_appointment", {
        p_doctor_id: doctorId,
        p_requested_date: date,
        p_notes: notes || null,
    });
}
async function haderDecideBooking(client, kind, args) {
    if (!["doctor", "center"].includes(kind))
        return { data: null, error: { message: "نوع الخدمة غير صالح." } };
    const remote = await haderBookingWriteGateway(client, "/v1/bookings/decision", {
        kind,
        appointment_id: args.p_appointment_id,
        action: args.p_action,
        appointment_at: args.p_appointment_at,
        rejection_reason: args.p_rejection_reason,
    });
    if (remote !== null)
        return remote;
    return client.rpc(kind === "center"
        ? "center_decide_appointment"
        : "doctor_decide_appointment", args);
}
