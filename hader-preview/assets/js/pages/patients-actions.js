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
    "refreshPortal": ["click", () => refreshPortal()],
    "logout": ["click", () => logout()],
    "showAuthTab-signup": ["click", () => showAuthTab('signup')],
    "showAuthTab-login": ["click", () => showAuthTab('login')],
    "signup": ["click", () => signup()],
    "login": ["click", () => login()],
    "openDoctorsPortal": ["click", () => openDoctorsPortal()],
    "openCentersPortal": ["click", () => openCentersPortal()],
    "openPatientMedicalRecord": ["click", () => openPatientMedicalRecord()],
    "location-href": ["click", () => location.assign('home-services.html?kind=laboratory')],
    "location-href-614b1eb2": ["click", () => location.assign('home-services.html?kind=male')],
    "openEmergencyChat": ["click", () => openEmergencyChat()],
    "backToPortals": ["click", () => backToPortals()],
    "startPatientEmergencyChat": ["click", () => startPatientEmergencyChat()],
    "filterMedicalCenters": ["input", () => filterMedicalCenters()],
    "backFromDoctors": ["click", () => backFromDoctors()],
    "findNearestDoctor": ["click", () => findNearestDoctor()],
    "backToPrevious": ["click", () => backToPrevious()],
    "backFromMedicalRecord": ["click", () => backFromMedicalRecord()],
    "saveMedicalHistory": ["click", () => saveMedicalHistory()],
    "uploadMedicalRecord": ["click", () => uploadMedicalRecord()],
    "openMyAppointments": ["click", () => openMyAppointments()],
});
