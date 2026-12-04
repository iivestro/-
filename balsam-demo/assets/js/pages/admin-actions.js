"use strict";
function bindPortalControls(actions) {
    for (const control of document.querySelectorAll("[data-hader-action]")) {
        const name = control.dataset.haderAction ?? "";
        if (!Object.hasOwn(actions, name))
            continue;
        const action = actions[name];
        if (!action)
            continue;
        const [event, handle] = action;
        control.addEventListener(event, () => { handle(control); });
    }
}
"use strict";
bindPortalControls({
    "refreshAll": ["click", () => refreshAll()],
    "logout": ["click", () => logout()],
    "login": ["click", () => login()],
    "location-href": ["click", () => location.assign('home-admin.html')],
    "showSection-homeSection": ["click", (control) => showSection('homeSection', control)],
    "showSection-patientsSection": ["click", (control) => showSection('patientsSection', control)],
    "showSection-bookingsSection": ["click", (control) => showSection('bookingsSection', control)],
    "showSection-doctorsSection": ["click", (control) => showSection('doctorsSection', control)],
    "showSection-manageDoctorsSection": ["click", (control) => showSection('manageDoctorsSection', control)],
    "showSection-representativesSection": ["click", (control) => showSection('representativesSection', control)],
    "showSection-emergencyDoctorSection": ["click", (control) => showSection('emergencyDoctorSection', control)],
    "renderBalsams": ["input", () => renderBalsams()],
    "loadBalsams": ["click", () => loadBalsams()],
    "loadDoctors": ["click", () => loadDoctors()],
    "loadRepresentatives": ["click", () => loadRepresentatives()],
    "renderRepresentatives": ["input", () => renderRepresentatives()],
    "loadEmergencyDoctor": ["click", () => loadEmergencyDoctor()],
    "toggleEmergencyDoctor": ["click", () => toggleEmergencyDoctor()],
    "renderAppointments": ["input", () => renderAppointments()],
    "loadAppointments": ["click", () => loadAppointments()],
    "captureClinicLocation": ["click", () => captureClinicLocation()],
});
