"use strict";
async function verifyAdmin(user) {
    const { data, error } = await db
        .from("profiles")
        .select("role,approval_status")
        .eq("id", user.id)
        .single();
    return (!error && data?.role === "admin" && data?.approval_status === "approved");
}
async function login() {
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    setText("error", "");
    if (!email || !password) {
        setText("error", "أدخل البريد الإلكتروني وكلمة المرور.");
        return;
    }
    const btn = document.getElementById("loginButton");
    btn.disabled = true;
    try {
        const { data, error } = await db.auth.signInWithPassword({
            email,
            password,
        });
        if (error)
            throw error;
        if (!(await verifyAdmin(data.user))) {
            await db.auth.signOut();
            throw new Error("هذا الحساب لا يملك صلاحية المدير.");
        }
        await showDashboard(data.user);
    }
    catch (e) {
        setText("error", portalErrorMessage(e) || "تعذر تسجيل الدخول.");
    }
    finally {
        btn.disabled = false;
    }
}
async function showDashboard(user) {
    document.getElementById("login").classList.add("hidden");
    document.getElementById("dashboard").classList.remove("hidden");
    document.getElementById("topActions").classList.remove("hidden");
    // Start with the visible dashboard only; load large tables when their section opens.
    await refreshDashboard();
    if (adminState.bookingsRefreshTimer)
        clearInterval(adminState.bookingsRefreshTimer);
    adminState.bookingsRefreshTimer = setInterval(async () => {
        if (document.hidden)
            return;
        const jobs = [];
        const home = document.getElementById("homeSection");
        const bookings = document.getElementById("bookingsSection");
        if (home && !home.classList.contains("hidden"))
            jobs.push(refreshDashboard());
        if (bookings && !bookings.classList.contains("hidden"))
            jobs.push(loadAppointments());
        if (jobs.length)
            await Promise.all(jobs).catch(() => console.warn("Dashboard refresh failed"));
    }, 30000);
}
/* تم إصلاح التنقل: صفحة المراكز تدخل ضمن الأقسام التي يتم إخفاؤها */
function reportAdminLoadFailure() {
    alert("تعذر تحميل البيانات. حاول مجدداً.");
}
function showSection(id, button) {
    [
        "homeSection",
        "patientsSection",
        "bookingsSection",
        "doctorsSection",
        "manageDoctorsSection",
        "representativesSection",
        "emergencyDoctorSection",
        "medicalCentersAdminSection",
    ].forEach((x) => {
        const section = document.getElementById(x);
        if (section)
            section.classList.add("hidden");
    });
    const target = document.getElementById(id);
    if (target)
        target.classList.remove("hidden");
    document
        .querySelectorAll(".side-link")
        .forEach((b) => b.classList.remove("active"));
    if (button)
        button.classList.add("active");
    if (id === "homeSection")
        renderCharts();
    if (id === "patientsSection")
        loadBalsams().catch(reportAdminLoadFailure);
    if (id === "bookingsSection")
        loadAppointments().catch(reportAdminLoadFailure);
    if (id === "doctorsSection")
        loadDoctorOptions().catch(reportAdminLoadFailure);
    if (id === "manageDoctorsSection")
        loadDoctors().catch(reportAdminLoadFailure);
    if (id === "representativesSection")
        loadRepresentatives().catch(reportAdminLoadFailure);
    if (id === "emergencyDoctorSection")
        loadEmergencyDoctor().catch(reportAdminLoadFailure);
    if (id === "medicalCentersAdminSection")
        window.loadMedicalCenters?.().catch(reportAdminLoadFailure);
}
