"use strict";
async function refreshAll() {
    const visible = (id) => {
        const section = document.getElementById(id);
        return Boolean(section && !section.classList.contains("hidden"));
    };
    const jobs = [refreshDashboard()];
    if (visible("patientsSection"))
        jobs.push(loadBalsams());
    if (visible("bookingsSection"))
        jobs.push(loadAppointments());
    if (visible("doctorsSection"))
        jobs.push(loadDoctorOptions());
    if (visible("manageDoctorsSection"))
        jobs.push(loadDoctors());
    if (visible("representativesSection"))
        jobs.push(loadRepresentatives());
    if (visible("emergencyDoctorSection"))
        jobs.push(loadEmergencyDoctor());
    if (visible("medicalCentersAdminSection") && window.loadMedicalCenters)
        jobs.push(window.loadMedicalCenters());
    await Promise.all(jobs);
}
async function refreshDashboard() {
    setText("dashboardError", "");
    const ids = [
        "totalBalsams",
        "bookedBalsams",
        "totalDoctors",
        "totalAppointments",
    ];
    ids.forEach((id) => setText(id, "..."));
    try {
        const [patients, doctors, appointments] = await Promise.all([
            db.from("profiles").select("id,created_at").eq("role", "patient"),
            db.from("profiles").select("id,created_at").eq("role", "doctor"),
            db.from("appointments").select("id,patient_id,created_at"),
        ]);
        if (patients.error)
            throw new Error("المراجعون: " + patients.error.message);
        if (doctors.error)
            throw new Error("الأطباء: " + doctors.error.message);
        if (appointments.error)
            throw new Error("الحجوزات: " + appointments.error.message);
        const patientRows = patients.data || [], doctorRows = doctors.data || [], appointmentRows = appointments.data || [];
        const booked = new Set(appointmentRows.map((a) => a.patient_id).filter(Boolean));
        setText("totalBalsams", patientRows.length);
        setText("bookedBalsams", booked.size);
        setText("totalDoctors", doctorRows.length);
        setText("totalAppointments", appointmentRows.length);
        adminState.chartData = {
            patients: patientRows,
            doctors: doctorRows,
            appointments: appointmentRows,
        };
        renderCharts();
    }
    catch (e) {
        setText("dashboardError", "تعذر تحميل المؤشرات: " + portalErrorMessage(e));
        ids.forEach((id) => setText(id, "—"));
    }
}
