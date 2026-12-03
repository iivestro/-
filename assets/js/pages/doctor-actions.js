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
    "loadAppointments": ["click", () => loadAppointments()],
    "loadRepManagement": ["click", () => loadRepManagement()],
    "logoutDoctor": ["click", () => logoutDoctor()],
    "loginDoctor": ["click", () => loginDoctor()],
    "showDoctorPanel-appointments": ["click", () => showDoctorPanel('appointments')],
    "showDoctorPanel-approvals": ["click", () => showDoctorPanel('approvals')],
    "showDoctorPanel-reps": ["click", () => showDoctorPanel('reps')],
    "HaderNav-more": ["click", () => window.HaderNav?.more()],
    "saveSchedule": ["click", () => saveSchedule()],
    "addRepVisitSlot": ["click", () => addRepVisitSlot()],
    "loadRepBookings": ["click", () => loadRepBookings()],
});
