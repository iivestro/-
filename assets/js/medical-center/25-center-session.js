"use strict";
/* تسجيل الخروج */
async function logout() {
    const confirmed = confirm("هل تريد تسجيل الخروج؟");
    if (!confirmed)
        return;
    const { error } = await db.auth.signOut();
    if (error) {
        alert("تعذر تسجيل الخروج: " + error.message);
        return;
    }
    currentCenterData = null;
    $("loginForm").reset();
    clearMessage("loginMessage");
    clearMessage("dashboardMessage");
    showLogin();
}
/* استعادة الجلسة عند فتح الصفحة */
async function initializePage() {
    try {
        const { data: { session }, error, } = await db.auth.getSession();
        if (error)
            throw error;
        if (!session) {
            showLogin();
            return;
        }
        const valid = await verifyCenterAccount();
        if (!valid)
            return;
        showMedicalCenterDashboard();
        await loadDashboard();
    }
    catch (error) {
        console.error("Initialization error:", error);
        showLogin();
        showMessage("loginMessage", "تعذر التحقق من الجلسة. يرجى تسجيل الدخول مجدداً.", "error");
    }
}
/* متابعة انتهاء الجلسة وتغييرات الدخول */
db.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT" || !session) {
        currentCenterData = null;
        showLogin();
    }
});
void initializePage();
