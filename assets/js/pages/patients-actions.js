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
    "location-href": ["click", () => location.assign('notifications.html?from=patient')],
    "haderProfile": ["click", () => haderProfile()],
    "refreshPortal": ["click", () => refreshPortal()],
    "logout": ["click", () => logout()],
    "showAuthTab-signup": ["click", () => showAuthTab('signup')],
    "showAuthTab-login": ["click", () => showAuthTab('login')],
    "signup": ["click", () => signup()],
    "login": ["click", () => login()],
    "haderGo-doctors": ["click", () => haderGo('doctors')],
    "haderGo-centers": ["click", () => haderGo('centers')],
    "location-href-614b1eb2": ["click", () => location.assign('home-services.html?kind=male')],
    "location-href-fe258d49": ["click", () => location.assign('home-services.html?kind=laboratory')],
    "haderGo-emergency": ["click", () => haderGo('emergency')],
    "backToPortals": ["click", () => backToPortals()],
    "startPatientEmergencyChat": ["click", () => startPatientEmergencyChat()],
    "openPatientOffers-medical_center": ["click", () => openPatientOffers('medical_center')],
    "filterMedicalCenters": ["input", () => filterMedicalCenters()],
    "backFromDoctors": ["click", () => backFromDoctors()],
    "openPatientOffers": ["click", () => openPatientOffers(currentCenterId ? 'medical_center' : 'doctor')],
    "findNearestDoctor": ["click", () => findNearestDoctor()],
    "backToPrevious": ["click", () => backToPrevious()],
    "backFromMedicalRecord": ["click", () => backFromMedicalRecord()],
    "saveMedicalHistory": ["click", () => saveMedicalHistory()],
    "uploadMedicalRecord": ["click", () => uploadMedicalRecord()],
    "openMyAppointments": ["click", () => openMyAppointments()],
    "haderGo-home": ["click", () => haderGo('home')],
    "haderGo-record": ["click", () => haderGo('record')],
    "haderGo-bookings": ["click", () => haderGo('bookings')],
    "haderMore": ["click", () => haderMore()],
    "this-closest-dialog": ["click", (control) => control.closest("dialog")?.close()],
    "location-href-57f538f8": ["click", () => location.assign('visit-services.html')],
    "haderInfo": ["click", () => haderInfo('سياسة الخصوصية', 'السياسة الرسمية قيد الاعتماد. يمكنك التواصل مع الدعم للاستفسار عن بياناتك.')],
    "haderInfo-39f3f024": ["click", () => haderInfo('شروط الاستخدام', 'الشروط الرسمية قيد الاعتماد. لا تعتمد على المحادثة بديلاً عن الإسعاف في الحالات الحرجة.')],
    "haderInfo-b6db1c24": ["click", () => haderInfo('حول حاضر', 'حاضر منصة لتنسيق الخدمات الطبية والحجوزات في العراق.')],
    "haderInfo-466f9015": ["click", () => haderInfo('حذف الحساب', 'الحذف الذاتي لم يُفعّل بعد. يمكنك التواصل مع الدعم لطلب مراجعة حذف حسابك.')],
});
