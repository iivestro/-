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
    "showTab-signup": ["click", () => showTab('signup')],
    "showTab-login": ["click", () => showTab('login')],
    "signup": ["click", () => signup()],
    "login": ["click", () => login()],
    "logout": ["click", () => logout()],
});
