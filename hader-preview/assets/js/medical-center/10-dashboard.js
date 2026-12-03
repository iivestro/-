"use strict";
function portalErrorMessage(reason) {
    return typeof reason === "object" && reason !== null && "message" in reason
        ? String(reason.message)
        : "";
}
"use strict";
/* تحميل لوحة المركز من RPC الآمنة */
async function loadDashboard() {
    clearMessage("dashboardMessage");
    if (typeof haderClearAppointmentRoots === "function")
        haderClearAppointmentRoots($("doctorsContainer"));
    $("doctorsContainer").innerHTML =
        '<div class="loading">جاري تحميل بيانات المركز والأطباء والحجوزات...</div>';
    try {
        const valid = await verifyCenterAccount();
        if (!valid)
            return;
        const { data: { user }, error: authError, } = await db.auth.getUser();
        if (authError || !user)
            throw new Error("انتهت جلسة الدخول.");
        const { data: center, error: centerError } = await db
            .from("medical_centers")
            .select("id,profile_id,name,city,address,phone,maps_url,is_active")
            .eq("profile_id", user.id)
            .maybeSingle();
        if (centerError)
            throw centerError;
        if (!center)
            throw new Error("لم يتم العثور على مركز مرتبط بهذا الحساب.");
        const { data: doctors, error: doctorsError } = await db
            .from("center_doctors")
            .select("id,center_id,profile_id,full_name,phone,specialty,qualification,experience_years,consultation_fee,is_active")
            .eq("center_id", center.id)
            .order("full_name");
        if (doctorsError)
            throw doctorsError;
        const { data: appointmentRows, error: appointmentsError } = await db.rpc("center_appointment_dashboard_data");
        if (appointmentsError)
            throw appointmentsError;
        const appointments = (appointmentRows || [])
            .filter((a) => a.center_id === center.id)
            .map((a) => ({
            id: a.appointment_id,
            patient_id: a.patient_id,
            center_id: a.center_id,
            center_doctor_id: a.center_doctor_id,
            requested_date: a.requested_date,
            appointment_at: a.appointment_at,
            status: a.appointment_status,
            notes: a.appointment_notes,
            rejection_reason: a.rejection_reason,
            created_at: a.created_at,
            patient_name: a.patient_name,
            patient_age: a.patient_age,
            patient_governorate: a.patient_governorate,
        }));
        currentCenterData = { center, doctors: doctors || [], appointments };
        renderCenter(center);
        renderCenterManagement(doctors || [], appointments, appointments);
    }
    catch (error) {
        $("doctorsContainer").innerHTML = "";
        showMessage("dashboardMessage", portalErrorMessage(error) || "حدث خطأ أثناء تحميل البيانات.", "error");
    }
}
