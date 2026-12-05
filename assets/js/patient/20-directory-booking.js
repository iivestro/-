"use strict";
function hideAllViews() {
    stopPatientEmergencyPolling();
    [
        "status",
        "portalChoices",
        "emergencyChat",
        "centers",
        "doctors",
        "myAppointments",
        "patientMedicalRecord",
    ].forEach((id) => el(id).classList.add("hidden"));
    el("myBookingsButton").classList.add("hidden");
}
function backToPortals() {
    stopPatientEmergencyPolling();
    patientState.currentCenterId = null;
    el("emergencyChat").classList.add("hidden");
    el("centers").classList.add("hidden");
    el("doctors").classList.add("hidden");
    el("myAppointments").classList.add("hidden");
    el("patientMedicalRecord").classList.add("hidden");
    el("portalChoices").classList.remove("hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
}
function openPatientMedicalRecord() {
    patientState.currentCenterId = null;
    el("portalChoices").classList.add("hidden");
    el("emergencyChat").classList.add("hidden");
    el("centers").classList.add("hidden");
    el("doctors").classList.add("hidden");
    el("myAppointments").classList.add("hidden");
    el("patientMedicalRecord").classList.remove("hidden");
    const dateInput = el("medicalRecordDate");
    if (dateInput && !dateInput.value)
        dateInput.value = baghdadDateOffset(0);
    Promise.all([loadMedicalHistory(), loadMedicalRecords()]).catch(() => alert("تعذر تحميل السجل الطبي. حاول مجدداً."));
    window.scrollTo({ top: 0, behavior: "smooth" });
}
function backFromMedicalRecord() {
    el("patientMedicalRecord").classList.add("hidden");
    backToPortals();
}
function openDoctorsPortal() {
    el("patientDoctorOfferLabel").textContent = "عروض الأطباء";
    patientState.currentCenterId = null;
    patientState.previousView = "doctors";
    el("portalChoices").classList.add("hidden");
    el("centers").classList.add("hidden");
    el("doctors").classList.remove("hidden");
    el("doctorsTitle").textContent = "الأطباء المعتمدون";
    el("doctorsIntro").textContent =
        "استعرض الأطباء المعتمدين واحجز موعدك مع الطبيب مباشرة.";
    el("nearestDoctorToolbar").classList.remove("hidden");
    el("doctorSearch").value = "";
    loadDoctors().catch(() => alert("تعذر تحميل الأطباء. حاول مجدداً."));
    window.scrollTo({ top: 0, behavior: "smooth" });
}
function openCentersPortal() {
    patientState.previousView = "centers";
    el("portalChoices").classList.add("hidden");
    el("doctors").classList.add("hidden");
    el("centers").classList.remove("hidden");
    loadMedicalCenters().catch(() => alert("تعذر تحميل المراكز. حاول مجدداً."));
    window.scrollTo({ top: 0, behavior: "smooth" });
}
function backFromDoctors() {
    if (patientState.currentCenterId) {
        patientState.currentCenterId = null;
        el("doctors").classList.add("hidden");
        el("centers").classList.remove("hidden");
    }
    else {
        backToPortals();
    }
}
