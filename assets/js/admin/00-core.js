"use strict";
function portalErrorMessage(reason) {
    return typeof reason === "object" && reason !== null && "message" in reason
        ? String(reason.message)
        : "";
}
const SUPABASE_URL = HADER_SUPABASE_CONFIG.url;
const SUPABASE_KEY = HADER_SUPABASE_CONFIG.publishableKey;
const CREATE_DOCTOR_URL = SUPABASE_URL + "/functions/v1/admin-create-doctor";
const CREATE_CENTER_DOCTOR_URL = SUPABASE_URL + "/functions/v1/admin-create-center-doctor";
const EMERGENCY_DOCTOR_URL = SUPABASE_URL + "/functions/v1/admin-manage-emergency-doctor";
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const adminState = {
    patientList: [],
    appointmentList: [],
    managedDoctors: [],
    managedRepresentatives: [],
    bookingsRefreshTimer: null,
    chartData: { patients: [], appointments: [], doctors: [] },
    emergencyDoctorAccount: null,
};
function setText(id, value) {
    const el = document.getElementById(id);
    if (el)
        el.textContent = String(value ?? "");
}
