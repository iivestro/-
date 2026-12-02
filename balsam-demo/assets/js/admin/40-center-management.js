"use strict";
/* ==========================================
   إدارة المراكز الطبية والاشتراكات والأطباء
   ========================================== */
(function () {
    "use strict";
    if (document.getElementById("medicalCentersAdminSection"))
        return;
    const workspace = document.querySelector(".workspace");
    const sidebar = document.querySelector(".sidebar-nav");
    if (!workspace || !sidebar) {
        console.error("تعذر العثور على لوحة الإدارة.");
        return;
    }
    const PAYMENT_DAYS = 30;
    const IMAGE_BUCKET = "medical-center-images";
    let centers = [];
    let centerDoctors = [];
    let selectedCenterId = "";
    const section = document.createElement("section");
    section.id = "medicalCentersAdminSection";
    section.className = "card hidden";
    section.innerHTML = `
    <div class="section-title">
      <div>
        <h2>إدارة المراكز الطبية</h2>
        <p class="muted">إدارة المراكز والأطباء والاشتراكات الشهرية.</p>
      </div>
      <button class="btn-light" id="mcRefresh">تحديث البيانات</button>
    </div>

    <div class="grid" style="margin:16px 0">
      <div class="stat">
        <span>إجمالي المراكز</span>
        <strong id="mcTotal">0</strong>
      </div>
      <div class="stat">
        <span>المراكز الفعالة</span>
        <strong id="mcActive">0</strong>
      </div>
      <div class="stat">
        <span>المراكز المتأخرة</span>
        <strong id="mcOverdue">0</strong>
      </div>
      <div class="stat">
        <span>إجمالي أطباء المراكز</span>
        <strong id="mcDoctorsTotal">0</strong>
      </div>
    </div>

    <hr>

    <h3>إضافة مركز طبي جديد</h3>

    <form id="mcCreateForm">
      <div class="form-grid">
        <div>
          <label>اسم المركز *</label>
          <input id="mcName" required maxlength="180">
        </div>
        <div>
          <label>رقم الهاتف</label>
          <input id="mcPhone" maxlength="30" inputmode="tel">
        </div>
        <div>
          <label>المحافظة *</label>
          <input id="mcCity" required value="النجف" maxlength="100">
        </div>
        <div>
          <label>العنوان</label>
          <input id="mcAddress" maxlength="500">
        </div>
        <div>
          <label>رابط الموقع على الخريطة</label>
          <input id="mcMaps" type="url" maxlength="1000" placeholder="https://...">
        </div>
        <div>
          <label>البريد الإلكتروني للحساب *</label>
          <input id="mcEmail" type="email" required>
        </div>
        <div>
          <label>كلمة المرور الأولية *</label>
          <input id="mcPassword" type="password" required minlength="10" autocomplete="new-password">
        </div>
      </div>
      <button id="mcCreateButton" type="submit">إنشاء حساب المركز</button>
    </form>

    <p id="mcCreateMessage"></p>
    <p id="mcCreateError" style="color:#c62828"></p>

    <hr>

    <div class="section-title">
      <div>
        <h3>اشتراكات المراكز الطبية</h3>
        <p class="muted">
          مدة الاشتراك 30 يوماً. يتم احتساب التأخر من تاريخ آخر دفعة،
          أو من تاريخ إنشاء المركز إذا لم تسجل دفعة سابقة.
        </p>
      </div>
      <button id="mcStopOverdue" class="reject-btn" type="button">
        إيقاف جميع المراكز المتأخرة
      </button>
    </div>

    <p id="mcPaymentMessage"></p>
    <p id="mcPaymentError" style="color:#c62828"></p>

    <div class="mc-center-toolbar">
      <div class="mc-center-search"><span aria-hidden="true">⌕</span><input id="mcCenterSearch" type="search" placeholder="ابحث باسم المركز أو المحافظة أو الهاتف..."></div>
      <select id="mcCenterFilter" aria-label="تصفية المراكز">
        <option value="all">كل المراكز</option><option value="active">المراكز الفعالة</option>
        <option value="inactive">المراكز الموقوفة</option><option value="overdue">اشتراك منتهي</option>
      </select>
      <span id="mcCenterResults" class="mc-center-results">قائمة المراكز</span>
    </div>
    <div id="mcCentersTable" class="mc-center-grid"><div class="admin-empty">جارٍ تحميل المراكز...</div></div>

    <hr>

    <h3>إدارة صورة المركز</h3>
    <p class="muted">يمكنك رفع صورة خاصة بالمركز لتظهر في صفحة المراكز.</p>

    <div class="form-grid">
      <div>
        <label>اختر المركز</label>
        <select id="mcImageCenter">
          <option value="">اختر المركز</option>
        </select>
      </div>
      <div>
        <label>صورة المركز</label>
        <input id="mcImageFile" type="file" accept="image/jpeg,image/png,image/webp">
      </div>
    </div>
    <div class="photo-preview">
      <img id="mcImagePreview" alt="صورة المركز" src="data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Crect width='120' height='120' fill='%23eaf8ff'/%3E%3C/svg%3E">
      <span id="mcImageInfo">اختر مركزاً وصورة للرفع.</span>
    </div>
    <button id="mcUploadImage" type="button">رفع صورة المركز</button>
    <p id="mcImageMessage"></p>
    <p id="mcImageError" style="color:#c62828"></p>

    <hr>

    <h3>إضافة طبيب إلى مركز طبي</h3>
    <p class="muted">
      يتم إنشاء سجل مستقل لكل طبيب داخل المركز، ولا يحتاج الطبيب إلى أن يكون
      مسجلاً كطبيب مستقل في المنصة.
    </p>

    <form id="mcDoctorForm">
      <div class="form-grid">
        <div>
          <label>اختر المركز *</label>
          <select id="mcDoctorCenter" required>
            <option value="">اختر المركز</option>
          </select>
        </div>
        <div>
          <label>اسم الطبيب الكامل *</label>
          <input id="mcDoctorName" required maxlength="180">
        </div>
        <div>
          <label>رقم الهاتف</label>
          <input id="mcDoctorPhone" maxlength="30" inputmode="tel">
        </div>

        <div>
          <label>البريد الإلكتروني للطبيب *</label>
          <input id="mcDoctorEmail" type="email" required>
        </div>

        <div>
          <label>كلمة المرور الأولية *</label>
          <input id="mcDoctorPassword" type="password" required minlength="10">
        </div>
        
         <div>
          <label>التخصص *</label>
          <input id="mcDoctorSpecialty" required maxlength="150" placeholder="مثلاً: طب الأسنان">
        </div>
        <div>
          <label>المؤهل العلمي</label>
          <input id="mcDoctorQualification" maxlength="180">
        </div>
        <div>
          <label>سنوات الخبرة</label>
          <input id="mcDoctorExperience" type="number" min="0" max="70" value="0">
        </div>
        <div>
          <label>أجرة الكشف بالدينار</label>
          <input id="mcDoctorFee" type="number" min="0" value="0">
        </div>
      </div>
      <label>نبذة عن الطبيب</label>
      <textarea id="mcDoctorBio" maxlength="2000"></textarea>
      <div class="admin-photo-upload"><label for="mcDoctorPhoto">صورة الطبيب (اختياري)</label><input id="mcDoctorPhoto" type="file" accept="image/jpeg,image/png,image/webp"><p class="photo-help">JPG أو PNG أو WebP — الحد الأقصى 5 ميغابايت.</p><div class="admin-photo-preview"><img id="mcDoctorPhotoPreview" alt="معاينة صورة الطبيب" src="data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Crect width='120' height='120' rx='18' fill='%23e7f5f3'/%3E%3Ccircle cx='60' cy='43' r='20' fill='%2394cce5'/%3E%3Cpath d='M22 108c3-24 17-36 38-36s35 12 38 36' fill='%2394cce5'/%3E%3C/svg%3E"><span id="mcDoctorPhotoInfo">ستظهر معاينة الصورة المختارة هنا.</span></div></div>
      <button id="mcDoctorCreateButton" type="submit">إضافة الطبيب إلى المركز</button>
    </form>

    <p id="mcDoctorMessage"></p>
    <p id="mcDoctorError" style="color:#c62828"></p>

    <hr>

    <div class="section-title">
      <div>
        <h3>الأطباء المسجلون داخل المراكز</h3>
        <p class="muted">اختر مركزاً لعرض أطبائه وإدارة حالتهم.</p>
      </div>
      <button class="btn-light" id="mcDoctorsRefresh" type="button">تحديث الأطباء</button>
    </div>

    <select id="mcDoctorsCenter">
      <option value="">اختر المركز</option>
    </select>

    <div class="admin-card-grid" id="mcDoctorsTable"><div class="admin-empty">اختر مركزاً لعرض الأطباء.</div></div>
  `;
    workspace.appendChild(section);
    const navButton = document.createElement("button");
    navButton.className = "side-link";
    navButton.type = "button";
    navButton.textContent = "إدارة المراكز الطبية";
    navButton.addEventListener("click", openSection);
    sidebar.appendChild(navButton);
    function el(id) {
        return document.getElementById(id);
    }
    let selectedCenterDoctorPhoto = null, centerDoctorPhotoPreviewUrl = null;
    const centerDoctorPhotoPlaceholder = el("mcDoctorPhotoPreview").src;
    function resetCenterDoctorPhoto() {
        selectedCenterDoctorPhoto = null;
        if (centerDoctorPhotoPreviewUrl) {
            URL.revokeObjectURL(centerDoctorPhotoPreviewUrl);
            centerDoctorPhotoPreviewUrl = null;
        }
        el("mcDoctorPhoto").value = "";
        el("mcDoctorPhotoPreview").src = centerDoctorPhotoPlaceholder;
        el("mcDoctorPhotoInfo").textContent = "ستظهر معاينة الصورة المختارة هنا.";
    }
    el("mcDoctorPhoto").addEventListener("change", (event) => {
        if (!(event.target instanceof HTMLInputElement))
            return;
        const file = event.target.files?.[0] || null;
        selectedCenterDoctorPhoto = null;
        if (centerDoctorPhotoPreviewUrl) {
            URL.revokeObjectURL(centerDoctorPhotoPreviewUrl);
            centerDoctorPhotoPreviewUrl = null;
        }
        if (!file) {
            el("mcDoctorPhotoPreview").src = centerDoctorPhotoPlaceholder;
            el("mcDoctorPhotoInfo").textContent = "ستظهر معاينة الصورة المختارة هنا.";
            return;
        }
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
            event.target.value = "";
            el("mcDoctorPhotoInfo").textContent =
                "الصيغة غير مدعومة. اختر JPG أو PNG أو WebP.";
            return;
        }
        if (file.size > 5 * 1024 * 1024) {
            event.target.value = "";
            el("mcDoctorPhotoInfo").textContent =
                "حجم الصورة يجب ألا يتجاوز 5 ميغابايت.";
            return;
        }
        selectedCenterDoctorPhoto = file;
        centerDoctorPhotoPreviewUrl = URL.createObjectURL(file);
        el("mcDoctorPhotoPreview").src = centerDoctorPhotoPreviewUrl;
        el("mcDoctorPhotoInfo").textContent =
            file.name + " — " + (file.size / 1024 / 1024).toFixed(2) + " MB";
    });
    function message(id, value) {
        const node = el(id);
        if (node)
            node.textContent = value || "";
    }
    function formatDate(value) {
        if (!value)
            return "غير محدد";
        const date = new Date(value);
        if (Number.isNaN(date.getTime()))
            return "غير محدد";
        return date.toLocaleDateString("ar-IQ", {
            year: "numeric",
            month: "long",
            day: "numeric",
        });
    }
    function getSubscriptionStart(center) {
        return (center.subscription_started_at ||
            center.last_payment_at ||
            (center.subscription_expires_at
                ? new Date(new Date(center.subscription_expires_at).getTime() - 30 * 86400000)
                : null));
    }
    function getSubscriptionInfo(center) {
        const startValue = getSubscriptionStart(center);
        if (!startValue) {
            return {
                overdue: true,
                remaining: 0,
                start: null,
                expiry: null,
            };
        }
        const start = new Date(startValue);
        if (Number.isNaN(start.getTime())) {
            return {
                overdue: true,
                remaining: 0,
                start: null,
                expiry: null,
            };
        }
        const expiry = center.subscription_expires_at
            ? new Date(center.subscription_expires_at)
            : new Date(start);
        if (!center.subscription_expires_at)
            expiry.setDate(expiry.getDate() + PAYMENT_DAYS);
        const remaining = Math.ceil((expiry.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
        return {
            overdue: remaining <= 0,
            remaining: Math.max(0, remaining),
            start,
            expiry,
        };
    }
    async function getAdminSession() {
        const { data, error } = await db.auth.getSession();
        if (error)
            throw error;
        const session = data.session;
        if (!session?.access_token) {
            throw new Error("انتهت جلسة الإدارة. سجل الدخول مجدداً.");
        }
        const { data: userData, error: userError } = await db.auth.getUser();
        if (userError || !userData.user) {
            throw new Error("تعذر التحقق من حساب المدير.");
        }
        const { data: profile, error: profileError } = await db
            .from("profiles")
            .select("role,approval_status")
            .eq("id", userData.user.id)
            .maybeSingle();
        if (profileError ||
            profile?.role !== "admin" ||
            profile?.approval_status !== "approved") {
            throw new Error("ليس لديك صلاحية إدارة المراكز.");
        }
        return session;
    }
    async function loadMedicalCenters() {
        message("mcCreateError", "");
        message("mcPaymentError", "");
        el("mcCentersTable").innerHTML =
            '<div class="admin-empty">جارٍ تحميل المراكز...</div>';
        try {
            await getAdminSession();
            const { data, error } = await db
                .from("medical_centers")
                .select("id,profile_id,name,city,address,phone,maps_url,is_active,created_at,last_payment_at,subscription_started_at,image_url,subscription_expires_at")
                .order("created_at", { ascending: false });
            if (error)
                throw error;
            centers = data || [];
            const { data: doctorRows, error: doctorError } = await db
                .from("center_doctors")
                .select("id,center_id,full_name,phone,specialty,qualification,bio,experience_years,consultation_fee,photo_url,is_active,created_at");
            if (doctorError)
                throw doctorError;
            centerDoctors = doctorRows || [];
            renderCenterStats();
            renderCentersTable();
            fillCenterSelects();
            if (selectedCenterId && centers.some((c) => c.id === selectedCenterId)) {
                el("mcDoctorsCenter").value = selectedCenterId;
                await loadCenterDoctors();
            }
            else {
                selectedCenterId = "";
                el("mcDoctorsTable").innerHTML =
                    '<tr><td colspan="6">اختر مركزاً لعرض الأطباء.</td></tr>';
            }
        }
        catch (error) {
            el("mcCentersTable").innerHTML =
                '<div class="admin-empty">تعذر تحميل المراكز.</div>';
            message("mcCreateError", "خطأ تحميل المراكز: " + portalErrorMessage(error));
        }
    }
    function renderCenterStats() {
        const overdueCount = centers.filter((c) => getSubscriptionInfo(c).overdue).length;
        const activeCount = centers.filter((c) => c.is_active === true).length;
        el("mcTotal").textContent = String(centers.length);
        el("mcActive").textContent = String(activeCount);
        el("mcOverdue").textContent = String(overdueCount);
        el("mcDoctorsTotal").textContent = String(centerDoctors.length);
    }
    function renderCentersTable() {
        const container = el("mcCentersTable");
        const term = (el("mcCenterSearch")?.value || "")
            .trim()
            .toLocaleLowerCase("ar");
        const filter = el("mcCenterFilter")?.value || "all";
        const filtered = centers.filter((center) => {
            const sub = getSubscriptionInfo(center), active = center.is_active === true;
            const matchesTerm = [
                center.name,
                center.city,
                center.phone,
                center.address,
            ]
                .filter(Boolean)
                .join(" ")
                .toLocaleLowerCase("ar")
                .includes(term);
            const matchesFilter = filter === "all" ||
                (filter === "active" && active) ||
                (filter === "inactive" && !active) ||
                (filter === "overdue" && sub.overdue);
            return matchesTerm && matchesFilter;
        });
        el("mcCenterResults").textContent =
            filtered.length + " من " + centers.length + " مركز";
        if (!filtered.length) {
            container.innerHTML =
                '<div class="admin-empty mc-center-empty">لا توجد مراكز مطابقة للبحث أو التصفية.</div>';
            return;
        }
        container.innerHTML = filtered
            .map((center) => {
            const subscription = getSubscriptionInfo(center), active = center.is_active === true;
            const doctorCount = centerDoctors.filter((d) => d.center_id === center.id).length;
            const startLabel = subscription.start
                ? formatDate(subscription.start)
                : "غير محدد";
            const expiryLabel = subscription.expiry
                ? formatDate(subscription.expiry)
                : "غير محدد";
            const initials = String(center.name || "م")
                .trim()
                .slice(0, 1);
            const image = center.image_url
                ? '<img src="' +
                    escapeHTML(center.image_url) +
                    '" alt="صورة ' +
                    escapeHTML(center.name || "المركز") +
                    '" loading="lazy">'
                : "<span>" + escapeHTML(initials) + "</span>";
            return `
        <article class="mc-center-card">
          <div class="mc-center-card-top"><div class="mc-center-identity">
            <div class="mc-center-avatar">${image}</div>
            <div class="mc-center-name"><h4>${escapeHTML(center.name || "مركز طبي")}</h4><p><span>⌖</span> ${escapeHTML(center.city || "المحافظة غير محددة")}</p></div>
          </div><span class="mc-state-pill ${active ? "is-active" : "is-paused"}">${active ? "فعال" : "موقوف"}</span></div>
          <div class="mc-center-facts">
            <div><small>رقم الهاتف</small><strong dir="ltr">${escapeHTML(center.phone || "غير مسجل")}</strong></div>
            <div><small>عدد الأطباء</small><strong>${doctorCount} طبيب</strong></div>
            <div><small>بداية الاشتراك</small><strong>${escapeHTML(startLabel)}</strong></div>
            <div><small>نهاية الاشتراك</small><strong>${escapeHTML(expiryLabel)}</strong></div>
          </div>
          ${center.address ? '<p class="mc-center-address">' + escapeHTML(center.address) + "</p>" : ""}
          <div class="mc-center-actions">
            <button type="button" class="mc-primary-action" onclick="mcChooseCenter('${center.id}')">إدارة الأطباء</button>
            <button type="button" onclick="mcRenewCenter('${center.id}')">تجديد الاشتراك</button>
            <button type="button" class="${active ? "mc-danger-action" : "mc-enable-action"}" onclick="mcToggleCenter('${center.id}')">${active ? "إيقاف المركز" : "إعادة التفعيل"}</button>
          </div>
        </article>`;
        })
            .join("");
    }
    function fillCenterSelects() {
        const selectIds = [
            "mcImageCenter",
            "mcDoctorCenter",
            "mcDoctorsCenter",
        ];
        selectIds.forEach((id) => {
            const select = el(id);
            const previous = select.value;
            select.innerHTML =
                '<option value="">اختر المركز</option>' +
                    centers
                        .map((center) => `
          <option value="${center.id}">
            ${escapeHTML(center.name)}
          </option>
        `)
                        .join("");
            if (centers.some((c) => c.id === previous)) {
                select.value = previous;
            }
        });
    }
    async function createCenter(event) {
        event.preventDefault();
        message("mcCreateError", "");
        message("mcCreateMessage", "");
        const button = el("mcCreateButton");
        button.disabled = true;
        try {
            const session = await getAdminSession();
            const payload = {
                name: el("mcName").value.trim(),
                phone: el("mcPhone").value.trim(),
                city: el("mcCity").value.trim(),
                address: el("mcAddress").value.trim(),
                maps_url: el("mcMaps").value.trim(),
                email: el("mcEmail").value.trim(),
                password: el("mcPassword").value,
            };
            if (!payload.name || !payload.city || !payload.email) {
                throw new Error("يرجى إكمال الحقول المطلوبة.");
            }
            if (payload.password.length < 10) {
                throw new Error("كلمة المرور يجب أن تكون 10 أحرف على الأقل.");
            }
            if (!confirm("هل تريد إنشاء حساب دخول مستقل لهذا المركز؟"))
                return;
            message("mcCreateMessage", "جارٍ إنشاء حساب المركز...");
            const response = await fetch(SUPABASE_URL + "/functions/v1/admin-create-medical-center", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: "Bearer " + session.access_token,
                    apikey: SUPABASE_KEY,
                },
                body: JSON.stringify(payload),
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(result.error ||
                    "تعذر إنشاء المركز. رمز الاستجابة: " + response.status);
            }
            el("mcCreateForm").reset();
            el("mcCity").value = "النجف";
            message("mcCreateMessage", "تم إنشاء حساب المركز الطبي بنجاح.");
            await loadMedicalCenters();
        }
        catch (error) {
            message("mcCreateMessage", "");
            message("mcCreateError", portalErrorMessage(error) || "حدث خطأ أثناء إنشاء المركز.");
        }
        finally {
            button.disabled = false;
        }
    }
    async function renewCenter(centerId) {
        const center = centers.find((c) => c.id === centerId);
        if (!center)
            return;
        if (!confirm("تأكيد تجديد اشتراك مركز " + center.name + " لمدة 30 يوماً؟"))
            return;
        message("mcPaymentError", "");
        message("mcPaymentMessage", "جارٍ تجديد الاشتراك...");
        try {
            await getAdminSession();
            const { data, error } = await haderServiceRpc(db, "admin_renew_clinical_subscription", { p_kind: "medical_center", p_id: centerId });
            if (error)
                throw error;
            if (!data)
                throw new Error("لم يتم تحديث المركز. تحقق من صلاحيات قاعدة البيانات.");
            await loadMedicalCenters();
            message("mcPaymentMessage", "تم تجديد اشتراك مركز " + center.name + " لمدة 30 يوماً.");
        }
        catch (error) {
            message("mcPaymentMessage", "");
            message("mcPaymentError", "تعذر تجديد الاشتراك: " + portalErrorMessage(error));
        }
    }
    async function toggleCenter(centerId) {
        const center = centers.find((c) => c.id === centerId);
        if (!center)
            return;
        const nextActive = center.is_active !== true;
        if (!confirm(nextActive
            ? "هل تريد إعادة تفعيل مركز " + center.name + "؟"
            : "هل تريد إيقاف مركز " + center.name + "؟ لن يتم حذف بياناته."))
            return;
        message("mcPaymentError", "");
        message("mcPaymentMessage", "جارٍ تحديث حالة المركز...");
        try {
            await getAdminSession();
            const { data, error } = await db
                .from("medical_centers")
                .update({
                is_active: nextActive,
                updated_at: new Date().toISOString(),
            })
                .eq("id", centerId)
                .select("id,is_active")
                .maybeSingle();
            if (error)
                throw error;
            if (!data) {
                throw new Error("لم يتم تحديث حالة المركز. تحقق من صلاحيات قاعدة البيانات.");
            }
            await loadMedicalCenters();
            message("mcPaymentMessage", nextActive
                ? "تمت إعادة تفعيل المركز بنجاح."
                : "تم إيقاف المركز إدارياً بنجاح.");
        }
        catch (error) {
            message("mcPaymentMessage", "");
            message("mcPaymentError", "تعذر تغيير حالة المركز: " + portalErrorMessage(error));
        }
    }
    async function stopOverdueCenters() {
        const overdueCenters = centers.filter((c) => c.is_active === true && getSubscriptionInfo(c).overdue);
        if (!overdueCenters.length) {
            message("mcPaymentError", "");
            message("mcPaymentMessage", "لا توجد مراكز فعالة متأخرة عن التسديد حالياً.");
            return;
        }
        if (!confirm("سيتم إيقاف " +
            overdueCenters.length +
            " مركزاً تجاوز اشتراكه 30 يوماً دون تسجيل دفعة.\n\nهل تريد المتابعة؟"))
            return;
        const button = el("mcStopOverdue");
        button.disabled = true;
        message("mcPaymentError", "");
        message("mcPaymentMessage", "جارٍ إيقاف المراكز المتأخرة...");
        try {
            await getAdminSession();
            const ids = overdueCenters.map((c) => c.id);
            const { data, error } = await db
                .from("medical_centers")
                .update({
                is_active: false,
                updated_at: new Date().toISOString(),
            })
                .in("id", ids)
                .eq("is_active", true)
                .select("id");
            if (error)
                throw error;
            const stoppedCount = (data || []).length;
            await loadMedicalCenters();
            message("mcPaymentMessage", "اكتملت العملية. تم إيقاف " +
                stoppedCount +
                " مركزاً من المراكز المتأخرة.");
        }
        catch (error) {
            message("mcPaymentMessage", "");
            message("mcPaymentError", "تعذر إيقاف المراكز: " + portalErrorMessage(error));
        }
        finally {
            button.disabled = false;
        }
    }
    async function createCenterDoctor(event) {
        event.preventDefault();
        message("mcDoctorError", "");
        message("mcDoctorMessage", "");
        const button = el("mcDoctorCreateButton");
        button.disabled = true;
        try {
            const session = await getAdminSession();
            const doctorPhotoFile = selectedCenterDoctorPhoto;
            const payload = {
                center_id: el("mcDoctorCenter").value,
                full_name: el("mcDoctorName").value.trim(),
                phone: el("mcDoctorPhone").value.trim(),
                email: el("mcDoctorEmail").value.trim().toLowerCase(),
                password: el("mcDoctorPassword").value,
                specialty: el("mcDoctorSpecialty").value.trim(),
                qualification: el("mcDoctorQualification").value.trim(),
                bio: el("mcDoctorBio").value.trim(),
                experience_years: Number(el("mcDoctorExperience").value || 0),
                consultation_fee: Number(el("mcDoctorFee").value || 0),
            };
            if (!payload.center_id) {
                throw new Error("يرجى اختيار المركز.");
            }
            if (!payload.full_name || !payload.specialty) {
                throw new Error("يرجى إدخال اسم الطبيب والتخصص.");
            }
            if (!payload.email.includes("@")) {
                throw new Error("يرجى إدخال بريد إلكتروني صحيح.");
            }
            if (payload.password.length < 10) {
                throw new Error("كلمة المرور يجب أن تكون 10 أحرف على الأقل.");
            }
            if (!Number.isInteger(payload.experience_years) ||
                payload.experience_years < 0 ||
                payload.experience_years > 70) {
                throw new Error("تحقق من سنوات الخبرة.");
            }
            if (!Number.isFinite(payload.consultation_fee) ||
                payload.consultation_fee < 0) {
                throw new Error("أجرة الكشف غير صحيحة.");
            }
            if (!confirm("سيتم إنشاء حساب دخول للطبيب " +
                payload.full_name +
                " وربطه بالمركز المحدد. هل تريد المتابعة؟")) {
                return;
            }
            const response = await fetch(CREATE_CENTER_DOCTOR_URL, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: "Bearer " + session.access_token,
                    apikey: SUPABASE_KEY,
                },
                body: JSON.stringify(payload),
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok || !result.success) {
                throw new Error(result.error ||
                    "تعذر إنشاء حساب الطبيب. رمز الخطأ: " + response.status);
            }
            const center = centers.find((c) => c.id === payload.center_id);
            let photoNote = "";
            if (doctorPhotoFile) {
                try {
                    const { data: createdDoctors, error: lookupError } = await db
                        .from("center_doctors")
                        .select("id")
                        .eq("center_id", payload.center_id)
                        .eq("full_name", payload.full_name)
                        .order("created_at", { ascending: false })
                        .limit(1);
                    if (lookupError)
                        throw lookupError;
                    const createdDoctor = createdDoctors?.[0];
                    if (!createdDoctor?.id)
                        throw new Error("تعذر العثور على سجل الطبيب بعد إنشائه.");
                    const extension = doctorPhotoFile.type === "image/png"
                        ? "png"
                        : doctorPhotoFile.type === "image/webp"
                            ? "webp"
                            : "jpg";
                    const photoPath = "center-doctors/" +
                        createdDoctor.id +
                        "/" +
                        Date.now() +
                        "." +
                        extension;
                    const { error: uploadError } = await db.storage
                        .from("doctor-photos")
                        .upload(photoPath, doctorPhotoFile, {
                        upsert: false,
                        contentType: doctorPhotoFile.type,
                        cacheControl: "3600",
                    });
                    if (uploadError)
                        throw uploadError;
                    const { data: publicData } = db.storage
                        .from("doctor-photos")
                        .getPublicUrl(photoPath), photoUrl = publicData?.publicUrl;
                    if (!photoUrl) {
                        await db.storage.from("doctor-photos").remove([photoPath]);
                        throw new Error("تعذر استخراج رابط الصورة.");
                    }
                    const { error: photoUpdateError } = await db
                        .from("center_doctors")
                        .update({
                        photo_url: photoUrl,
                        updated_at: new Date().toISOString(),
                    })
                        .eq("id", createdDoctor.id);
                    if (photoUpdateError) {
                        await db.storage.from("doctor-photos").remove([photoPath]);
                        throw photoUpdateError;
                    }
                }
                catch (photoError) {
                    photoNote = " لكن تعذر رفع الصورة: " + portalErrorMessage(photoError);
                }
            }
            el("mcDoctorForm").reset();
            resetCenterDoctorPhoto();
            message("mcDoctorMessage", "تم إنشاء حساب الطبيب وربطه بمركز " +
                (center?.name || "") +
                " بنجاح." +
                photoNote);
            selectedCenterId = payload.center_id;
            el("mcDoctorsCenter").value = payload.center_id;
            await loadMedicalCenters();
            await loadCenterDoctors();
        }
        catch (error) {
            message("mcDoctorMessage", "");
            message("mcDoctorError", "تعذر إنشاء حساب الطبيب: " + portalErrorMessage(error));
        }
        finally {
            button.disabled = false;
        }
    }
    async function loadCenterDoctors() {
        const centerId = el("mcDoctorsCenter").value;
        const tbody = el("mcDoctorsTable");
        selectedCenterId = centerId || "";
        if (!centerId) {
            tbody.innerHTML =
                '<div class="admin-empty">اختر مركزاً لعرض الأطباء.</div>';
            return;
        }
        tbody.innerHTML =
            '<div class="admin-empty">جارٍ تحميل أطباء المركز...</div>';
        try {
            await getAdminSession();
            const { data, error } = await db
                .from("center_doctors")
                .select("id,center_id,full_name,phone,specialty,qualification,bio,experience_years,consultation_fee,photo_url,is_active,created_at")
                .eq("center_id", centerId)
                .order("created_at", { ascending: false });
            if (error)
                throw error;
            const rows = data || [];
            centerDoctors = centerDoctors
                .filter((d) => d.center_id !== centerId)
                .concat(rows);
            if (!rows.length) {
                tbody.innerHTML =
                    '<div class="admin-empty">لا يوجد أطباء مسجلون في هذا المركز حتى الآن.</div>';
                renderCenterStats();
                renderCentersTable();
                return;
            }
            tbody.innerHTML = rows
                .map((doctor) => {
                const active = doctor.is_active === true, doctorName = doctor.full_name || "طبيب";
                return `<article class="admin-record-card"><div class="admin-record-head"><div class="admin-avatar">${doctor.photo_url ? `<img src="${escapeHTML(doctor.photo_url)}" alt="">` : `<span>${escapeHTML(doctorName.trim().slice(0, 1) || "ط")}</span>`}</div><div class="admin-record-title"><strong>${escapeHTML(doctorName)}</strong><span>${escapeHTML(doctor.specialty || "تخصص غير محدد")}</span></div></div><div class="admin-record-details"><div class="admin-detail"><small>رقم الهاتف</small><strong>${escapeHTML(doctor.phone || "غير مسجل")}</strong></div><div class="admin-detail"><small>المؤهل العلمي</small><strong>${escapeHTML(doctor.qualification || "غير محدد")}</strong></div><div class="admin-detail"><small>سنوات الخبرة</small><strong>${escapeHTML(doctor.experience_years ?? "—")}</strong></div><div class="admin-detail"><small>أجرة الكشف</small><strong>${Number(doctor.consultation_fee || 0).toLocaleString("en-US")} د.ع</strong></div></div><div class="admin-record-foot"><span class="status ${active ? "approved" : "rejected"}">${active ? "فعال" : "موقوف"}</span><div class="admin-card-actions"><button type="button" class="btn-light" onclick="mcEditCenterDoctor('${doctor.id}')">تعديل البيانات</button><button type="button" class="${active ? "reject-btn" : "approve-btn"}" onclick="mcToggleCenterDoctor('${doctor.id}')">${active ? "إيقاف الطبيب" : "تفعيل الطبيب"}</button><button type="button" class="reject-btn" onclick="mcDeleteCenterDoctor('${doctor.id}')">حذف السجل</button></div></div></article>`;
            })
                .join("");
            renderCenterStats();
            renderCentersTable();
        }
        catch (error) {
            tbody.innerHTML =
                '<div class="admin-empty">تعذر تحميل الأطباء: ' +
                    escapeHTML(portalErrorMessage(error)) +
                    "</div>";
        }
    }
    async function toggleCenterDoctor(doctorId) {
        const doctor = centerDoctors.find((d) => d.id === doctorId);
        if (!doctor)
            return;
        const nextActive = doctor.is_active !== true;
        if (!confirm(nextActive
            ? "هل تريد إعادة تفعيل الطبيب " + doctor.full_name + "؟"
            : "هل تريد إيقاف الطبيب " + doctor.full_name + " داخل المركز؟"))
            return;
        try {
            await getAdminSession();
            const { error } = await db
                .from("center_doctors")
                .update({
                is_active: nextActive,
                updated_at: new Date().toISOString(),
            })
                .eq("id", doctorId);
            if (error)
                throw error;
            message("mcDoctorError", "");
            message("mcDoctorMessage", nextActive ? "تم تفعيل الطبيب." : "تم إيقاف الطبيب.");
            await loadCenterDoctors();
        }
        catch (error) {
            message("mcDoctorError", "تعذر تحديث الطبيب: " + portalErrorMessage(error));
        }
    }
    async function editCenterDoctor(doctorId) {
        const doctor = centerDoctors.find((d) => d.id === doctorId);
        if (!doctor)
            return;
        const fullName = prompt("اسم الطبيب:", doctor.full_name || "");
        if (fullName === null)
            return;
        const phone = prompt("رقم الهاتف:", doctor.phone || "");
        if (phone === null)
            return;
        const specialty = prompt("التخصص:", doctor.specialty || "");
        if (specialty === null)
            return;
        const qualification = prompt("المؤهل العلمي:", doctor.qualification || "");
        if (qualification === null)
            return;
        const experienceText = prompt("سنوات الخبرة:", String(doctor.experience_years ?? 0));
        if (experienceText === null)
            return;
        const feeText = prompt("أجرة الكشف:", String(doctor.consultation_fee ?? 0));
        if (feeText === null)
            return;
        const bio = prompt("نبذة عن الطبيب:", doctor.bio || "");
        if (bio === null)
            return;
        const experience = Number(experienceText);
        const fee = Number(feeText);
        if (!fullName.trim() ||
            !specialty.trim() ||
            !Number.isInteger(experience) ||
            experience < 0 ||
            experience > 70 ||
            !Number.isFinite(fee) ||
            fee < 0) {
            alert("تحقق من الاسم والتخصص وسنوات الخبرة وأجرة الكشف.");
            return;
        }
        try {
            await getAdminSession();
            const { error } = await db
                .from("center_doctors")
                .update({
                full_name: fullName.trim(),
                phone: phone.trim(),
                specialty: specialty.trim(),
                qualification: qualification.trim(),
                experience_years: experience,
                consultation_fee: fee,
                bio: bio.trim(),
                updated_at: new Date().toISOString(),
            })
                .eq("id", doctorId);
            if (error)
                throw error;
            message("mcDoctorError", "");
            message("mcDoctorMessage", "تم تحديث بيانات الطبيب بنجاح.");
            await loadCenterDoctors();
        }
        catch (error) {
            message("mcDoctorError", "تعذر تعديل بيانات الطبيب: " + portalErrorMessage(error));
        }
    }
    async function deleteCenterDoctor(doctorId) {
        const doctor = centerDoctors.find((d) => d.id === doctorId);
        if (!doctor)
            return;
        if (!confirm("هل تريد حذف سجل الطبيب " +
            doctor.full_name +
            " من هذا المركز؟ لا يمكن التراجع عن الحذف."))
            return;
        try {
            await getAdminSession();
            const { error } = await db
                .from("center_doctors")
                .delete()
                .eq("id", doctorId);
            if (error)
                throw error;
            message("mcDoctorError", "");
            message("mcDoctorMessage", "تم حذف سجل الطبيب من المركز.");
            await loadMedicalCenters();
            await loadCenterDoctors();
        }
        catch (error) {
            message("mcDoctorError", "تعذر حذف الطبيب: " + portalErrorMessage(error));
        }
    }
    async function uploadCenterImage() {
        message("mcImageMessage", "");
        message("mcImageError", "");
        const centerId = el("mcImageCenter").value;
        const file = el("mcImageFile").files?.[0];
        if (!centerId) {
            message("mcImageError", "اختر المركز أولاً.");
            return;
        }
        if (!file) {
            message("mcImageError", "اختر صورة المركز.");
            return;
        }
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
            message("mcImageError", "الصيغ المقبولة JPG وPNG وWebP فقط.");
            return;
        }
        if (file.size > 5 * 1024 * 1024) {
            message("mcImageError", "حجم الصورة يجب ألا يتجاوز 5 ميغابايت.");
            return;
        }
        const button = el("mcUploadImage");
        button.disabled = true;
        try {
            await getAdminSession();
            const extension = file.type === "image/png"
                ? "png"
                : file.type === "image/webp"
                    ? "webp"
                    : "jpg";
            const path = centerId + "/" + Date.now() + "." + extension;
            const { error: uploadError } = await db.storage
                .from(IMAGE_BUCKET)
                .upload(path, file, {
                upsert: false,
                contentType: file.type,
                cacheControl: "3600",
            });
            if (uploadError)
                throw uploadError;
            const { data: publicData } = db.storage
                .from(IMAGE_BUCKET)
                .getPublicUrl(path);
            const imageUrl = publicData?.publicUrl;
            if (!imageUrl) {
                await db.storage.from(IMAGE_BUCKET).remove([path]);
                throw new Error("تعذر استخراج رابط الصورة.");
            }
            const { error: updateError } = await db
                .from("medical_centers")
                .update({
                image_url: imageUrl,
                updated_at: new Date().toISOString(),
            })
                .eq("id", centerId);
            if (updateError) {
                await db.storage.from(IMAGE_BUCKET).remove([path]);
                throw updateError;
            }
            message("mcImageMessage", "تم رفع صورة المركز وحفظها بنجاح.");
            el("mcImagePreview").src = imageUrl;
            el("mcImageInfo").textContent = file.name;
            await loadMedicalCenters();
        }
        catch (error) {
            message("mcImageError", "تعذر رفع الصورة: " + portalErrorMessage(error));
        }
        finally {
            button.disabled = false;
        }
    }
    function chooseCenter(centerId) {
        selectedCenterId = centerId;
        el("mcDoctorsCenter").value = centerId;
        el("mcDoctorCenter").value = centerId;
        loadCenterDoctors();
        el("mcDoctorsCenter").scrollIntoView({
            behavior: "smooth",
            block: "center",
        });
    }
    function openSection() {
        [
            "homeSection",
            "patientsSection",
            "bookingsSection",
            "doctorsSection",
            "manageDoctorsSection",
            "representativesSection",
            "emergencyDoctorSection",
            "medicalCentersAdminSection",
        ].forEach((id) => {
            const item = document.getElementById(id);
            if (item)
                item.classList.add("hidden");
        });
        section.classList.remove("hidden");
        document.querySelectorAll(".side-link").forEach((button) => {
            button.classList.remove("active");
        });
        navButton.classList.add("active");
        loadMedicalCenters();
    }
    el("mcCreateForm").addEventListener("submit", createCenter);
    el("mcRefresh").addEventListener("click", loadMedicalCenters);
    el("mcCenterSearch").addEventListener("input", renderCentersTable);
    el("mcCenterFilter").addEventListener("change", renderCentersTable);
    el("mcStopOverdue").addEventListener("click", stopOverdueCenters);
    el("mcDoctorForm").addEventListener("submit", createCenterDoctor);
    el("mcDoctorsCenter").addEventListener("change", loadCenterDoctors);
    el("mcDoctorsRefresh").addEventListener("click", loadCenterDoctors);
    el("mcUploadImage").addEventListener("click", uploadCenterImage);
    el("mcImageCenter").addEventListener("change", () => {
        const center = centers.find((c) => c.id === el("mcImageCenter").value);
        if (center?.image_url) {
            el("mcImagePreview").src = center.image_url;
            el("mcImageInfo").textContent = "الصورة الحالية للمركز.";
        }
        else {
            el("mcImageInfo").textContent = "لا توجد صورة مسجلة لهذا المركز.";
        }
    });
    el("mcImageFile").addEventListener("change", (event) => {
        if (!(event.target instanceof HTMLInputElement))
            return;
        const file = event.target.files?.[0];
        if (!file)
            return;
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
            message("mcImageError", "صيغة الصورة غير مدعومة.");
            event.target.value = "";
            return;
        }
        if (file.size > 5 * 1024 * 1024) {
            message("mcImageError", "حجم الصورة أكبر من 5 ميغابايت.");
            event.target.value = "";
            return;
        }
        el("mcImagePreview").src = URL.createObjectURL(file);
        el("mcImageInfo").textContent = file.name;
        message("mcImageError", "");
    });
    window.mcRenewCenter = renewCenter;
    window.mcToggleCenter = toggleCenter;
    window.loadMedicalCenters = loadMedicalCenters;
    window.mcChooseCenter = chooseCenter;
    window.mcToggleCenterDoctor = toggleCenterDoctor;
    window.mcEditCenterDoctor = editCenterDoctor;
    window.mcDeleteCenterDoctor = deleteCenterDoctor;
})();
