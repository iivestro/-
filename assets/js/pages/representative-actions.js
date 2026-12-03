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
    "logout": ["click", () => logout()],
    "showSection-doctors": ["click", (control) => showSection('doctors', control)],
    "showSection-bookings": ["click", (control) => showSection('bookings', control)],
    "refreshAll": ["click", () => refreshAll()],
});
