"use strict";
/* إدارة المندوبين */
function representativeStatusLabel(status) {
    const labels = {
        pending: "بانتظار الموافقة",
        approved: "مقبول",
        rejected: "مرفوض",
        suspended: "موقوف",
    };
    return labels[status] || status || "غير محدد";
}
function representativeEmployerLabel(type) {
    return type === "scientific_office"
        ? "مكتب علمي"
        : type === "company"
            ? "شركة"
            : type || "غير محدد";
}
async function loadRepresentatives() {
    const tbody = document.getElementById("representativesTable");
    if (!tbody)
        return;
    setText("representativesError", "");
    setText("representativesMessage", "");
    tbody.innerHTML = '<div class="admin-empty">جارٍ تحميل المندوبين...</div>';
    const { data, error } = await db
        .from("rep_accounts")
        .select("profile_id,employer_type,employer_name,status,created_at,subscription_started_at,subscription_expires_at,profiles!rep_accounts_profile_id_fkey(full_name,governorate,approval_status,created_at)")
        .order("created_at", { ascending: false })
        .overrideTypes();
    if (error) {
        adminState.managedRepresentatives = [];
        tbody.innerHTML = '<div class="admin-empty">تعذر تحميل المندوبين.</div>';
        setText("representativesError", "تعذر تحميل المندوبين: " + error.message);
        return;
    }
    adminState.managedRepresentatives = (data || []).map((row) => ({
        ...row,
        profile: row.profiles || {},
    }));
    const ids = adminState.managedRepresentatives
        .map((row) => row.profile_id)
        .filter(Boolean);
    if (ids.length) {
        const phoneResult = await haderServiceRpc(db, "admin_get_profile_phones", {
            p_profile_ids: ids,
        });
        if (phoneResult.error)
            setText("representativesError", "تم تحميل المندوبين، لكن تعذر تحميل أرقام الهواتف: " +
                phoneResult.error.message);
        else {
            const phoneMap = new Map((phoneResult.data || []).map((item) => [item.profile_id, item.phone]));
            adminState.managedRepresentatives = adminState.managedRepresentatives.map((row) => ({
                ...row,
                phone: phoneMap.get(row.profile_id) || "",
            }));
        }
    }
    renderRepresentatives();
}
function representativeDate(value) {
    if (!value)
        return "غير محدد";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? "غير محدد"
        : date.toLocaleDateString("ar-IQ", {
            year: "numeric",
            month: "long",
            day: "numeric",
            timeZone: "Asia/Baghdad",
        });
}
function representativeCard(row) {
    const status = row.status || "pending", name = row.profile?.full_name || "غير محدد";
    const registered = representativeDate(row.created_at || row.profile?.created_at);
    const started = representativeDate(row.subscription_started_at);
    const expires = representativeDate(row.subscription_expires_at);
    let actions = "";
    if (status === "pending")
        actions = `<button class="approve-btn" onclick="changeRepresentativeStatus('${row.profile_id}','approved')">موافقة وتفعيل الحساب</button><button class="reject-btn" onclick="changeRepresentativeStatus('${row.profile_id}','rejected')">رفض الطلب</button>`;
    else if (status === "approved")
        actions = `<button class="reject-btn" onclick="changeRepresentativeStatus('${row.profile_id}','suspended')">إيقاف الحساب</button><button type="button" onclick="rpZEAWYtiB6bJ16NuLbGCc6CZ6jJdKfb63('${row.profile_id}')">تجديد الاشتراك</button>`;
    else if (status === "suspended")
        actions = `<button class="approve-btn" onclick="changeRepresentativeStatus('${row.profile_id}','approved')">إعادة التفعيل</button><button class="reject-btn" onclick="changeRepresentativeStatus('${row.profile_id}','rejected')">رفض الحساب</button>`;
    else if (status === "rejected")
        actions = `<button class="approve-btn" onclick="changeRepresentativeStatus('${row.profile_id}','approved')">قبول الحساب</button>`;
    return `<article class="admin-record-card representative-record">
  <div class="admin-record-head"><div class="admin-avatar"><span>${escapeHTML(name.trim().slice(0, 1) || "م")}</span></div><div class="admin-record-title"><strong>${escapeHTML(name)}</strong><span>${escapeHTML(representativeEmployerLabel(row.employer_type))}</span></div><span class="rep-status ${escapeHTML(status)}">${escapeHTML(representativeStatusLabel(status))}</span></div>
  <div class="representative-info-block"><h4>المعلومات الشخصية</h4><div class="admin-record-details">
   <div class="admin-detail"><small>رقم الهاتف</small><strong dir="ltr">${escapeHTML(row.phone || "غير مسجل")}</strong></div>
   <div class="admin-detail"><small>المحافظة</small><strong>${escapeHTML(row.profile?.governorate || "غير محددة")}</strong></div>
   <div class="admin-detail"><small>نوع جهة العمل</small><strong>${escapeHTML(representativeEmployerLabel(row.employer_type))}</strong></div>
   <div class="admin-detail"><small>اسم المكتب / الشركة</small><strong>${escapeHTML(row.employer_name || "غير محدد")}</strong></div>
   <div class="admin-detail"><small>تاريخ تقديم الطلب</small><strong>${escapeHTML(registered)}</strong></div>
  </div></div>
  <div class="representative-info-block"><h4>الاشتراك</h4><div class="admin-record-details">
   <div class="admin-detail"><small>تاريخ الاشتراك</small><strong>${escapeHTML(started)}</strong></div>
   <div class="admin-detail"><small>تاريخ انتهاء الاشتراك</small><strong>${escapeHTML(expires)}</strong></div>
  </div></div>
  <div class="admin-record-foot"><div class="admin-card-actions">${actions || "—"}</div></div>
 </article>`;
}
function renderRepresentatives() {
    const pendingBox = document.getElementById("representativePendingTable");
    const otherBox = document.getElementById("representativesTable");
    if (!pendingBox || !otherBox)
        return;
    const term = (document.getElementById("representativeSearch")?.value || "")
        .trim()
        .toLowerCase();
    const matches = adminState.managedRepresentatives.filter((row) => {
        const profile = row.profile || {};
        return [
            profile.full_name,
            row.phone,
            profile.governorate,
            row.employer_type,
            row.employer_name,
            representativeStatusLabel(row.status),
            row.subscription_expires_at &&
                (Date.parse(row.subscription_expires_at) > Date.now()
                    ? "اشتراك فعال"
                    : "اشتراك منتهٍ"),
            representativeDate(row.subscription_started_at),
            representativeDate(row.subscription_expires_at),
        ]
            .join(" ")
            .toLowerCase()
            .includes(term);
    });
    const pending = matches.filter((row) => (row.status || "pending") === "pending");
    const others = matches.filter((row) => (row.status || "pending") !== "pending");
    const stats = document.getElementById("representativesStats");
    if (stats) {
        const count = (value) => adminState.managedRepresentatives.filter((row) => (row.status || "pending") === value).length;
        stats.innerHTML = `<div class="admin-mini-stat"><span>إجمالي الحسابات</span><strong>${adminState.managedRepresentatives.length}</strong></div><div class="admin-mini-stat"><span>طلبات تنتظر موافقتك</span><strong>${count("pending")}</strong></div><div class="admin-mini-stat"><span>حسابات مفعّلة</span><strong>${count("approved")}</strong></div><div class="admin-mini-stat"><span>موقوفة أو مرفوضة</span><strong>${count("suspended") + count("rejected")}</strong></div>`;
    }
    const pendingCount = document.getElementById("representativePendingCount");
    if (pendingCount)
        pendingCount.textContent = pending.length.toLocaleString("ar-IQ") + " طلب";
    pendingBox.innerHTML = pending.length
        ? pending.map(representativeCard).join("")
        : '<div class="admin-empty">لا توجد طلبات جديدة بانتظار الموافقة حالياً.</div>';
    otherBox.innerHTML = others.length
        ? others.map(representativeCard).join("")
        : '<div class="admin-empty">لا توجد حسابات أخرى مطابقة للبحث.</div>';
}
async function changeRepresentativeStatus(profileId, status) {
    const labels = {
        approved: "قبول المندوب",
        rejected: "رفض المندوب",
        suspended: "إيقاف المندوب",
    };
    const action = labels[status] || "تغيير حالة المندوب";
    if (!confirm("هل تريد " + action + "؟"))
        return;
    setText("representativesError", "");
    setText("representativesMessage", "جارٍ تحديث حالة المندوب...");
    const { data, error } = await haderServiceRpc(db, "admin_set_representative_status", { p_profile_id: profileId, p_status: status });
    if (error || data !== true) {
        setText("representativesMessage", "");
        setText("representativesError", "تعذر تحديث حالة المندوب: " +
            (error?.message || "لم تؤكد قاعدة البيانات نجاح العملية."));
        return;
    }
    setText("representativesMessage", "تم تحديث حالة المندوب بنجاح.");
    await loadRepresentatives();
}
/* إدارة حساب طبيب الطوارئ عبر Edge Function محمية */
async function emergencyDoctorRequest(payload) {
    const { data: sessionData, error: sessionError } = await db.auth.getSession();
    if (sessionError)
        throw sessionError;
    const session = sessionData.session;
    if (!session?.access_token)
        throw new Error("انتهت جلسة المدير. سجّل الدخول مجدداً.");
    const response = await fetch(EMERGENCY_DOCTOR_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + session.access_token,
            apikey: SUPABASE_KEY,
        },
        body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok)
        throw new Error(result.error || "فشل تنفيذ الطلب، رمز الحالة: " + response.status);
    return result;
}
async function loadEmergencyDoctor() {
    setText("emergencyDoctorError", "");
    setText("emergencyDoctorMessage", "");
    setText("emergencyDoctorStatus", "جارٍ التحقق من حالة الحساب...");
    const createArea = document.getElementById("emergencyDoctorCreateArea");
    const toggleButton = document.getElementById("toggleEmergencyDoctorButton");
    toggleButton.classList.add("hidden");
    adminState.emergencyDoctorAccount = null;
    const { data, error } = await db
        .from("emergency_doctor_accounts")
        .select("profile_id,is_active,created_at,profiles!emergency_doctor_accounts_profile_id_fkey(full_name)")
        .eq("singleton", true)
        .maybeSingle()
        .overrideTypes();
    if (error) {
        setText("emergencyDoctorStatus", "تعذر قراءة حالة الحساب.");
        setText("emergencyDoctorError", "تعذر تحميل حالة طبيب الطوارئ: " + error.message);
        createArea.classList.add("hidden");
        return;
    }
    if (!data) {
        setText("emergencyDoctorStatus", "لا يوجد حساب طبيب طوارئ حتى الآن.");
        setText("emergencyDoctorDetails", "يمكنك إنشاء الحساب المستقل من النموذج أدناه.");
        createArea.classList.remove("hidden");
        return;
    }
    adminState.emergencyDoctorAccount = data;
    createArea.classList.add("hidden");
    const active = data.is_active === true;
    setText("emergencyDoctorStatus", active ? "الحساب مفعل ويعمل" : "الحساب موقوف إدارياً");
    document.getElementById("emergencyDoctorStatus").innerHTML =
        `<span class="emergency-status ${active ? "active" : "inactive"}">${active ? "حساب مفعل" : "حساب موقوف"}</span>`;
    const doctorName = data.profiles?.full_name || "طبيب الطوارئ";
    const createdAt = data.created_at
        ? new Date(data.created_at).toLocaleDateString("ar-IQ")
        : "غير محدد";
    setText("emergencyDoctorDetails", "اسم الحساب: " + doctorName + " | تاريخ الإنشاء: " + createdAt);
    toggleButton.textContent = active
        ? "إيقاف حساب طبيب الطوارئ"
        : "إعادة تفعيل حساب طبيب الطوارئ";
    toggleButton.classList.remove("hidden");
    toggleButton.className = active ? "reject-btn" : "approve-btn";
}
document
    .getElementById("emergencyDoctorForm")
    .addEventListener("submit", async (event) => {
    event.preventDefault();
    setText("emergencyDoctorError", "");
    setText("emergencyDoctorMessage", "");
    const button = document.getElementById("crpZELkorMwhkkpShF5PvT8YnqRCupnLTNG");
    button.disabled = true;
    try {
        const payload = {
            action: "create",
            full_name: document.getElementById("emergencyDoctorName").value.trim(),
            phone: document.getElementById("emergencyDoctorPhone").value.trim(),
            email: document.getElementById("emergencyDoctorEmail").value.trim(),
            password: document.getElementById("emergencyDoctorPassword").value,
        };
        if (!payload.full_name ||
            !payload.phone ||
            !payload.email ||
            !payload.password) {
            throw new Error("يرجى ملء جميع الحقول.");
        }
        if (payload.password.length < 10)
            throw new Error("كلمة المرور يجب أن تكون 10 أحرف على الأقل.");
        if (!confirm("هل تريد إنشاء حساب طبيب الطوارئ المستقل بهذه البيانات؟"))
            return;
        setText("emergencyDoctorMessage", "جارٍ إنشاء حساب طبيب الطوارئ...");
        const result = await emergencyDoctorRequest(payload);
        setText("emergencyDoctorMessage", result.message || "تم إنشاء حساب طبيب الطوارئ بنجاح.");
        document.getElementById("emergencyDoctorForm").reset();
        await loadEmergencyDoctor();
    }
    catch (e) {
        setText("emergencyDoctorMessage", "");
        setText("emergencyDoctorError", portalErrorMessage(e) || "حدث خطأ أثناء إنشاء الحساب.");
    }
    finally {
        button.disabled = false;
    }
});
async function toggleEmergencyDoctor() {
    if (!adminState.emergencyDoctorAccount)
        return;
    const currentlyActive = adminState.emergencyDoctorAccount.is_active === true;
    const nextActive = !currentlyActive;
    const question = nextActive
        ? "هل تريد إعادة تفعيل حساب طبيب الطوارئ؟"
        : "هل تريد إيقاف حساب طبيب الطوارئ؟ لن يتم حذف الحساب.";
    if (!confirm(question))
        return;
    const button = document.getElementById("toggleEmergencyDoctorButton");
    button.disabled = true;
    setText("emergencyDoctorError", "");
    setText("emergencyDoctorMessage", "جارٍ تحديث حالة الحساب...");
    try {
        const result = await emergencyDoctorRequest({
            action: "set_active",
            is_active: nextActive,
        });
        setText("emergencyDoctorMessage", result.message || "تم تحديث حالة الحساب.");
        await loadEmergencyDoctor();
    }
    catch (e) {
        setText("emergencyDoctorMessage", "");
        setText("emergencyDoctorError", portalErrorMessage(e) || "تعذر تحديث حالة الحساب.");
    }
    finally {
        button.disabled = false;
    }
}
async function logout() {
    if (adminState.bookingsRefreshTimer)
        clearInterval(adminState.bookingsRefreshTimer);
    await db.auth.signOut();
    location.reload();
}
window.addEventListener("resize", () => {
    if (!document.getElementById("homeSection").classList.contains("hidden"))
        renderCharts();
});
db.auth.getSession().then(async ({ data }) => {
    const user = data.session?.user;
    if (!user)
        return;
    if (await verifyAdmin(user))
        await showDashboard(user);
    else
        await db.auth.signOut();
});
(function () {
    const originalLoadRepresentatives = window.loadRepresentatives;
    if (typeof originalLoadRepresentatives !== "function") {
        console.error("loadRepresentatives غير موجودة");
        return;
    }
    const section = document.getElementById("representativesSection");
    const renderRepresentativeCards = window.renderRepresentatives;
    if (typeof renderRepresentativeCards !== "function") {
        console.error("representative card renderer unavailable");
        return;
    }
    if (!section)
        return;
    const style = document.createElement("style");
    style.textContent =
        ".rep-subscription{display:inline-block;padding:6px 10px;border-radius:20px;font-size:12px;white-space:nowrap}.rep-subscription.active{background:#e0f7ee;color:#087a53}.rep-subscription.expired{background:#ffe8eb;color:#b42335}.rep-subscription.pending{background:#fff4d6;color:#8a6415}";
    document.head.appendChild(style);
    const heading = section.querySelector("thead tr");
    if (heading)
        heading.innerHTML =
            "<th>اسم المندوب</th><th>الهاتف</th><th>المحافظة</th><th>نوع جهة العمل</th><th>اسم الجهة</th><th>تاريخ التسجيل</th><th>الحالة الإدارية</th><th>تاريخ الاشتراك</th><th>تاريخ انتهاء الاشتراك</th><th>الإجراءات</th>";
    const description = section.querySelector(".section-title p");
    if (description)
        description.textContent =
            "إدارة حسابات المندوبين مع عرض تاريخ الاشتراك وتاريخ انتهائه.";
    window.renderRepresentatives = function () {
        renderRepresentativeCards();
    };
    window.loadRepresentatives = async function () {
        await originalLoadRepresentatives();
        const { data, error } = await db
            .from("rep_accounts")
            .select("profile_id,subscription_started_at,subscription_expires_at");
        if (error) {
            setText("representativesError", "تم تحميل بيانات المندوبين، لكن تعذر تحميل الاشتراكات: " +
                error.message);
            return;
        }
        const subscriptionMap = new Map((data || []).map(function (item) {
            return [item.profile_id, item];
        }));
        adminState.managedRepresentatives = (adminState.managedRepresentatives || []).map(function (row) {
            return Object.assign({}, row, subscriptionMap.get(row.profile_id) || {});
        });
        window.renderRepresentatives();
    };
    async function renewRepresentativeSubscription(profileId) {
        const row = (adminState.managedRepresentatives || []).find(function (item) {
            return item.profile_id === profileId;
        });
        if (!row)
            return;
        const name = row.profile?.full_name || "المندوب";
        if (!confirm("تأكيد تجديد اشتراك " + name + " لمدة 30 يوماً؟"))
            return;
        setText("representativesError", "");
        setText("representativesMessage", "جارٍ تجديد الاشتراك...");
        const { data, error } = await haderServiceRpc(db, "admin_renew_representative_subscription", { p_profile_id: profileId });
        if (error || !data) {
            setText("representativesMessage", "");
            setText("representativesError", "تعذر تجديد الاشتراك: " +
                (error?.message || "لم تُرجع قاعدة البيانات تاريخ انتهاء الاشتراك."));
            return;
        }
        await window.loadRepresentatives();
        setText("representativesMessage", "تم تجديد اشتراك " + name + " لمدة 30 يوماً.");
    }
    window.rpZEAWYtiB6bJ16NuLbGCc6CZ6jJdKfb63 = function (profileId) {
        renewRepresentativeSubscription(profileId).catch(() => {
            setText("representativesMessage", "");
            setText("representativesError", "تعذر تجديد الاشتراك. تحقق من حالة الاشتراك قبل إعادة المحاولة.");
        });
    };
})();
