"use strict";
function portalErrorMessage(reason) {
    return typeof reason === "object" && reason !== null && "message" in reason
        ? String(reason.message)
        : "";
}
/* إعداد الاتصال */
const SUPABASE_URL = HADER_SUPABASE_CONFIG.url;
const SUPABASE_KEY = HADER_SUPABASE_CONFIG.publishableKey;
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
let currentCenterData = null;
let isBusy = false;
const $ = (id) => document.getElementById(id);
function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
    })[char] ?? char);
}
function showMessage(elementId, message, type = "info") {
    const element = $(elementId);
    if (!element)
        return;
    const box = document.createElement("div");
    box.className = "message";
    if (["info", "success", "error", "warning"].includes(type))
        box.classList.add(type);
    box.textContent = String(message ?? "");
    element.replaceChildren(box);
}
function clearMessage(elementId) {
    const element = $(elementId);
    if (element)
        element.innerHTML = "";
}
function formatDate(value) {
    if (!value)
        return "غير محدد";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "غير محدد";
    }
    return date.toLocaleString("ar-IQ", {
        dateStyle: "medium",
        timeStyle: "short",
    });
}
function statusText(status) {
    const statuses = {
        pending: "بانتظار الموافقة",
        approved: "تمت الموافقة",
        rejected: "مرفوض",
        completed: "مكتمل",
        cancelled: "ملغي",
    };
    return statuses[status] || status || "غير معروف";
}
function statusClass(status) {
    if (status === "pending")
        return "pending";
    if (status === "approved" || status === "completed")
        return "approved";
    if (status === "rejected" || status === "cancelled")
        return "rejected";
    return "pending";
}
function showLogin() {
    $("loginSection").classList.remove("hidden");
    $("dashboardSection").classList.add("hidden");
    $("dashboardActions").classList.add("hidden");
}
function showMedicalCenterDashboard() {
    $("loginSection").classList.add("hidden");
    $("dashboardSection").classList.remove("hidden");
    $("dashboardActions").classList.remove("hidden");
}
/* التحقق من الحساب */
async function verifyCenterAccount() {
    const { data: { user }, error: authError, } = await db.auth.getUser();
    if (authError || !user) {
        showLogin();
        return false;
    }
    const { data: profile, error } = await db
        .from("profiles")
        .select("id, role, approval_status, full_name")
        .eq("id", user.id)
        .maybeSingle();
    if (error) {
        throw new Error("تعذر التحقق من بيانات الحساب.");
    }
    if (!profile ||
        profile.role !== "medical_center" ||
        profile.approval_status !== "approved") {
        await db.auth.signOut();
        showLogin();
        showMessage("loginMessage", "هذا الحساب ليس حساب مركز طبي معتمداً أو أن صلاحية دخوله غير مفعلة.", "error");
        return false;
    }
    return true;
}
/* تسجيل الدخول */
$("loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (isBusy)
        return;
    isBusy = true;
    const button = $("loginButton");
    button.disabled = true;
    button.textContent = "جاري التحقق...";
    clearMessage("loginMessage");
    try {
        const email = $("email").value.trim();
        const password = $("password").value;
        const { error } = await db.auth.signInWithPassword({
            email,
            password,
        });
        if (error) {
            throw new Error("بيانات الدخول غير صحيحة أو تعذر تسجيل الدخول.");
        }
        const valid = await verifyCenterAccount();
        if (!valid)
            return;
        showMedicalCenterDashboard();
        await loadDashboard();
    }
    catch (error) {
        showMessage("loginMessage", portalErrorMessage(error) || "حدث خطأ أثناء تسجيل الدخول.", "error");
    }
    finally {
        isBusy = false;
        button.disabled = false;
        button.textContent = "تسجيل الدخول";
    }
});
