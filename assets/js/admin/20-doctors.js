"use strict";
/* إدارة الأطباء */
async function loadDoctors() {
    const tbody = document.getElementById("doctorsTable");
    if (!tbody)
        return;
    setText("manageDoctorsError", "");
    tbody.innerHTML = '<div class="admin-empty">جارٍ تحميل الأطباء...</div>';
    const { data, error } = await db
        .from("doctors")
        .select("id,profile_id,specialty_id,clinic_id,qualification,experience_years,consultation_fee,is_active,admin_is_active,created_at,subscription_started_at,subscription_expires_at,photo_url,bio,specialties(name_ar),clinics(name,address,phone,maps_url,latitude,longitude)")
        .order("created_at", { ascending: false })
        .overrideTypes();
    if (error) {
        setText("manageDoctorsError", "تعذر تحميل الأطباء: " + error.message);
        tbody.innerHTML = '<div class="admin-empty">تعذر تحميل الأطباء.</div>';
        return;
    }
    adminState.managedDoctors = data || [];
    const ids = adminState.managedDoctors.map((d) => d.profile_id).filter(Boolean);
    let profiles = [];
    if (ids.length) {
        const result = await db
            .from("profiles")
            .select("id,full_name")
            .in("id", ids);
        if (result.error) {
            setText("manageDoctorsError", result.error.message);
            return;
        }
        profiles = result.data || [];
        const phoneResult = await haderServiceRpc(db, "admin_get_profile_phones", {
            p_profile_ids: ids,
        });
        if (phoneResult.error) {
            setText("manageDoctorsError", "تعذر تحميل أرقام هواتف الأطباء: " + phoneResult.error.message);
            return;
        }
        const phoneMap = new Map((phoneResult.data || []).map((x) => [x.profile_id, x.phone]));
        profiles = profiles.map((p) => ({ ...p, phone: phoneMap.get(p.id) || "" }));
    }
    adminState.managedDoctors = adminState.managedDoctors.map((d) => ({
        ...d,
        profile: profiles.find((p) => p.id === d.profile_id) || {},
    }));
    if (!adminState.managedDoctors.length) {
        tbody.innerHTML =
            '<div class="admin-empty">لا توجد سجلات أطباء حتى الآن.</div>';
        const stats = document.getElementById("doctorsStats");
        if (stats)
            stats.innerHTML = "";
        return;
    }
    const activeCount = adminState.managedDoctors.filter((d) => d.admin_is_active !== false &&
        d.subscription_expires_at &&
        new Date(d.subscription_expires_at) > new Date()).length;
    const stats = document.getElementById("doctorsStats");
    if (stats)
        stats.innerHTML = `<div class="admin-mini-stat"><span>إجمالي الأطباء</span><strong>${adminState.managedDoctors.length}</strong></div><div class="admin-mini-stat"><span>اشتراكات فعالة</span><strong>${activeCount}</strong></div><div class="admin-mini-stat"><span>موقوفون / منتهية</span><strong>${adminState.managedDoctors.length - activeCount}</strong></div>`;
    tbody.innerHTML = adminState.managedDoctors
        .map((d) => {
        const adminActive = d.admin_is_active !== false, subscriptionDate = d.subscription_expires_at
            ? new Date(d.subscription_expires_at)
            : null, validDate = subscriptionDate && !Number.isNaN(subscriptionDate.getTime()), expired = !validDate || subscriptionDate <= new Date();
        let statusLabel = "نشط", statusClass = "approved";
        if (!adminActive) {
            statusLabel = "موقوف إدارياً";
            statusClass = "rejected";
        }
        else if (expired) {
            statusLabel = "منتهي الاشتراك";
            statusClass = "rejected";
        }
        const dateOptions = {
            year: "numeric",
            month: "long",
            day: "numeric",
            timeZone: "Asia/Baghdad",
        }, startDate = d.subscription_started_at
            ? new Date(d.subscription_started_at)
            : null, startLabel = startDate && !Number.isNaN(startDate.getTime())
            ? startDate.toLocaleDateString("ar-IQ", dateOptions)
            : "غير محدد", expiryLabel = validDate
            ? subscriptionDate.toLocaleDateString("ar-IQ", dateOptions)
            : "غير محدد", name = d.profile?.full_name || "طبيب";
        return `<article class="admin-record-card"><div class="admin-record-head"><div class="admin-avatar">${d.photo_url ? `<img src="${escapeHTML(d.photo_url)}" alt="">` : `<span>${escapeHTML(name.trim().slice(0, 1) || "ط")}</span>`}</div><div class="admin-record-title"><strong>${escapeHTML(name)}</strong><span>${escapeHTML(d.specialties?.name_ar || "تخصص غير محدد")}</span></div></div><div class="admin-record-details"><div class="admin-detail"><small>العيادة</small><strong>${escapeHTML(d.clinics?.name || "غير محددة")}</strong></div><div class="admin-detail"><small>حالة الحساب</small><strong><span class="status ${statusClass}">${statusLabel}</span></strong></div><div class="admin-detail"><small>تاريخ الاشتراك</small><strong>${escapeHTML(startLabel)}</strong></div><div class="admin-detail"><small>تاريخ انتهاء الاشتراك</small><strong>${escapeHTML(expiryLabel)}</strong></div></div><div class="admin-record-foot"><span class="small">${expired ? "يحتاج إلى تجديد" : "الاشتراك فعال"}</span><div class="admin-card-actions"><button class="btn-light" onclick="editDoctor('${d.id}')">تعديل البيانات</button><button class="btn-light" onclick="updateClinicCoordinates('${d.id}')">تحديث موقع العيادة</button><button class="${adminActive ? "reject-btn" : "approve-btn"}" onclick="toggleDoctorActive('${d.id}',${adminActive})">${adminActive ? "إيقاف إدارياً" : "رفع الإيقاف"}</button><button onclick="renewDoctorSubscription('${d.id}')">تجديد الاشتراك</button></div></div></article>`;
    })
        .join("");
}
async function updateClinicCoordinates(doctorId) {
    const d = adminState.managedDoctors.find((x) => x.id === doctorId);
    if (!d?.clinic_id) {
        setText("manageDoctorsError", "لا توجد عيادة مرتبطة بهذا الطبيب.");
        return;
    }
    const latitudeText = prompt("خط العرض لموقع العيادة:", String(d.clinics?.latitude ?? ""));
    if (latitudeText === null)
        return;
    const longitudeText = prompt("خط الطول لموقع العيادة:", String(d.clinics?.longitude ?? ""));
    if (longitudeText === null)
        return;
    const latRaw = latitudeText.trim(), lonRaw = longitudeText.trim();
    if (Boolean(latRaw) !== Boolean(lonRaw)) {
        setText("manageDoctorsError", "أدخل خط العرض وخط الطول معاً، أو اتركهما فارغين لمسح الموقع.");
        return;
    }
    let latitude = null, longitude = null;
    if (latRaw && lonRaw) {
        latitude = Number(latRaw);
        longitude = Number(lonRaw);
        if (!Number.isFinite(latitude) ||
            latitude < -90 ||
            latitude > 90 ||
            !Number.isFinite(longitude) ||
            longitude < -180 ||
            longitude > 180) {
            setText("manageDoctorsError", "إحداثيات موقع العيادة غير صحيحة.");
            return;
        }
    }
    const { error } = await db
        .from("clinics")
        .update({ latitude, longitude })
        .eq("id", d.clinic_id);
    if (error) {
        setText("manageDoctorsError", "تعذر تحديث إحداثيات العيادة: " + error.message);
        return;
    }
    setText("manageDoctorsMessage", "تم تحديث إحداثيات موقع العيادة.");
    await loadDoctors();
}
function captureClinicLocation() {
    const status = document.getElementById("clinicLocationCaptureMessage");
    if (!navigator.geolocation) {
        status.textContent = "المتصفح لا يدعم تحديد الموقع.";
        return;
    }
    status.textContent = "جارٍ تحديد الموقع...";
    navigator.geolocation.getCurrentPosition((position) => {
        document.getElementById("clinicLatitude").value =
            position.coords.latitude.toFixed(6);
        document.getElementById("clinicLongitude").value =
            position.coords.longitude.toFixed(6);
        status.textContent =
            "تم تحديد الموقع. تأكد أن جهازك موجود في العيادة قبل حفظ الطبيب.";
    }, (error) => {
        status.textContent =
            error.code === 1
                ? "اسمح للمتصفح باستخدام الموقع ثم حاول مجدداً."
                : "تعذر تحديد الموقع حالياً.";
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
}
async function editDoctor(id) {
    const d = adminState.managedDoctors.find((x) => x.id === id);
    if (!d)
        return;
    const name = prompt("اسم الطبيب:", d.profile?.full_name || "");
    if (name === null)
        return;
    const phone = prompt("رقم الهاتف:", d.profile?.phone || "");
    if (phone === null)
        return;
    const qualification = prompt("المؤهل العلمي:", d.qualification || "");
    if (qualification === null)
        return;
    const expText = prompt("سنوات الخبرة:", String(d.experience_years ?? 0));
    if (expText === null)
        return;
    const feeText = prompt("أجرة الكشف بالدينار:", String(d.consultation_fee ?? 0));
    if (feeText === null)
        return;
    const bio = prompt("نبذة الطبيب:", d.bio || "");
    if (bio === null)
        return;
    const photo = prompt("رابط صورة الطبيب:", d.photo_url || "");
    if (photo === null)
        return;
    const address = prompt("عنوان العيادة:", d.clinics?.address || "");
    if (address === null)
        return;
    const clinicPhone = prompt("هاتف العيادة:", d.clinics?.phone || "");
    if (clinicPhone === null)
        return;
    const maps = prompt("رابط Google Maps:", d.clinics?.maps_url || "");
    if (maps === null)
        return;
    const exp = Number(expText), fee = Number(feeText);
    if (!Number.isInteger(exp) ||
        exp < 0 ||
        exp > 70 ||
        !Number.isFinite(fee) ||
        fee < 0) {
        alert("تحقق من سنوات الخبرة وأجرة الكشف.");
        return;
    }
    const { error: pe } = await db
        .from("profiles")
        .update({ full_name: name.trim(), updated_at: new Date().toISOString() })
        .eq("id", d.profile_id)
        .eq("role", "doctor");
    if (pe) {
        setText("manageDoctorsError", "تعذر تحديث حساب الطبيب: " + pe.message);
        return;
    }
    const phoneResult = await haderServiceRpc(db, "admin_update_profile_phone", {
        p_profile_id: d.profile_id,
        p_phone: phone.trim(),
    });
    if (phoneResult.error) {
        setText("manageDoctorsError", "تم تحديث الاسم، لكن تعذر تحديث رقم الهاتف: " + phoneResult.error.message);
        return;
    }
    const { error: de } = await db
        .from("doctors")
        .update({
        qualification: qualification.trim(),
        experience_years: exp,
        consultation_fee: fee,
        bio: bio.trim(),
        photo_url: photo.trim(),
    })
        .eq("id", id);
    if (de) {
        setText("manageDoctorsError", "تعذر تحديث بيانات الطبيب: " + de.message);
        return;
    }
    const { error: ce } = await db
        .from("clinics")
        .update({
        address: address.trim(),
        phone: clinicPhone.trim(),
        maps_url: maps.trim(),
    })
        .eq("id", d.clinic_id);
    if (ce) {
        setText("manageDoctorsError", "تم تعديل الطبيب لكن تعذر تعديل العيادة: " + ce.message);
        return;
    }
    setText("manageDoctorsMessage", "تم تحديث بيانات الطبيب والعيادة ورقم الهاتف بنجاح.");
    await loadDoctors();
}
async function toggleDoctorActive(id, currentAdminActive) {
    const d = adminState.managedDoctors.find((x) => x.id === id);
    if (!d)
        return;
    const action = currentAdminActive
        ? "إيقاف الطبيب إدارياً"
        : "رفع الإيقاف الإداري عن الطبيب";
    const explanation = currentAdminActive
        ? "سيختفي الطبيب عن المراجعين ويُمنع من الدخول والحجوزات الجديدة، حتى لو كان اشتراكه مدفوعاً."
        : "سيعود الطبيب للعمل فقط إذا كان اشتراكه ما زال سارياً. إذا انتهى الاشتراك يجب تجديده أولاً.";
    if (!confirm("هل تريد " +
        action +
        " " +
        (d.profile?.full_name || "") +
        "؟ " +
        explanation))
        return;
    const { error } = await db
        .from("doctors")
        .update({ admin_is_active: !currentAdminActive })
        .eq("id", id);
    if (error) {
        setText("manageDoctorsError", "تعذر تغيير الحالة الإدارية: " + error.message);
        return;
    }
    setText("manageDoctorsMessage", currentAdminActive
        ? "تم إيقاف الطبيب إدارياً دون حذف سجلاته."
        : "تم رفع الإيقاف الإداري. حالة الاشتراك تحدد إمكانية عمل الطبيب.");
    await Promise.all([loadDoctors(), refreshDashboard()]);
}
async function renewDoctorSubscription(id) {
    const d = adminState.managedDoctors.find((x) => x.id === id);
    if (!d)
        return;
    if (!confirm("تأكيد تجديد اشتراك الطبيب " +
        (d.profile?.full_name || "") +
        " لمدة 30 يوماً؟"))
        return;
    const { data: expiry, error } = await haderServiceRpc(db, "admin_renew_clinical_subscription", { p_kind: "doctor", p_id: id });
    if (error) {
        setText("manageDoctorsError", "تعذر تجديد الاشتراك: " + error.message);
        return;
    }
    const next = new Date(expiry);
    setText("manageDoctorsMessage", "تم تجديد الاشتراك حتى " +
        next.toLocaleDateString("ar-IQ") +
        ". إذا كان الطبيب موقوفاً إدارياً فسيبقى موقوفاً.");
    await Promise.all([loadDoctors(), refreshDashboard()]);
}
async function loadDoctorOptions() {
    const specialtySelect = document.getElementById("specialty");
    specialtySelect.innerHTML = '<option value="">اختر التخصص</option>';
    const { data, error } = await db
        .from("specialties")
        .select("id,name_ar")
        .eq("is_active", true)
        .order("name_ar");
    if (error) {
        setText("doctorError", "تعذر تحميل التخصصات: " + error.message);
        return;
    }
    (data || []).forEach((row) => {
        const option = document.createElement("option");
        option.value = row.id;
        option.textContent = row.name_ar || "تخصص";
        specialtySelect.appendChild(option);
    });
}
async function findOrCreateClinic(clinicName, clinicAddress, clinicMapsUrl, latitudeValue, longitudeValue) {
    const cleanName = clinicName.trim(), cleanAddress = clinicAddress.trim(), cleanMapsUrl = clinicMapsUrl.trim();
    const latitudeText = String(latitudeValue || "").trim(), longitudeText = String(longitudeValue || "").trim();
    if (Boolean(latitudeText) !== Boolean(longitudeText))
        throw new Error("أدخل خط العرض وخط الطول معاً.");
    let latitude = null, longitude = null;
    if (latitudeText && longitudeText) {
        latitude = Number(latitudeText);
        longitude = Number(longitudeText);
        if (!Number.isFinite(latitude) ||
            latitude < -90 ||
            latitude > 90 ||
            !Number.isFinite(longitude) ||
            longitude < -180 ||
            longitude > 180)
            throw new Error("إحداثيات موقع العيادة غير صحيحة.");
    }
    if (!cleanName)
        throw new Error("يرجى كتابة اسم العيادة.");
    if (!cleanAddress)
        throw new Error("يرجى كتابة عنوان العيادة بالتفصيل.");
    const mapsPattern = /^https:\/\/(www\.)?(google\.[^/]+\/maps|maps\.google\.[^/]+|maps\.app\.goo\.gl)(\/|$|\?)/i;
    if (!mapsPattern.test(cleanMapsUrl))
        throw new Error("يرجى إدخال رابط Google Maps صحيح يبدأ بـ https://.");
    const { data: existing, error: searchError } = await db
        .from("clinics")
        .select("id")
        .eq("name", cleanName)
        .limit(1)
        .maybeSingle();
    if (searchError)
        throw new Error("تعذر البحث عن العيادة: " + searchError.message);
    if (existing) {
        const clinicUpdate = { address: cleanAddress, maps_url: cleanMapsUrl };
        if (latitude !== null) {
            clinicUpdate.latitude = latitude;
            clinicUpdate.longitude = longitude;
        }
        const { error: updateError } = await db
            .from("clinics")
            .update(clinicUpdate)
            .eq("id", existing.id);
        if (updateError)
            throw new Error("تعذر تحديث عنوان وموقع العيادة: " + updateError.message);
        return existing.id;
    }
    const { data: created, error: createError } = await db
        .from("clinics")
        .insert({
        name: cleanName,
        address: cleanAddress,
        maps_url: cleanMapsUrl,
        city: "Najaf",
        is_active: true,
        latitude,
        longitude,
    })
        .select("id")
        .single();
    if (createError)
        throw new Error("تعذر إنشاء العيادة: " + createError.message);
    if (!created?.id)
        throw new Error("لم يتم الحصول على رقم العيادة.");
    return created.id;
}
document
    .getElementById("doctorForm")
    .addEventListener("submit", async (event) => {
    event.preventDefault();
    setText("doctorError", "");
    setText("doctorMessage", "");
    const button = document.getElementById("createDoctorButton");
    button.disabled = true;
    try {
        const { data: sessionData, error: sessionError } = await db.auth.getSession();
        if (sessionError)
            throw sessionError;
        const session = sessionData.session;
        if (!session?.access_token)
            throw new Error("انتهت الجلسة. سجّل الدخول مجدداً.");
        const photoFile = adminPhotoState.selectedDoctorPhoto;
        if (photoFile && photoFile.size > 5 * 1024 * 1024)
            throw new Error("حجم الصورة يجب ألا يتجاوز 5 ميغابايت.");
        const clinicName = document.getElementById("clinicName").value.trim();
        const clinicAddress = document
            .getElementById("clinicAddress")
            .value.trim();
        const clinicMapsUrl = document
            .getElementById("clinicMapsUrl")
            .value.trim();
        const clinicLatitude = document.getElementById("clinicLatitude").value;
        const clinicLongitude = document.getElementById("clinicLongitude").value;
        if (!clinicName)
            throw new Error("يرجى كتابة اسم العيادة.");
        if (!clinicAddress)
            throw new Error("يرجى كتابة عنوان العيادة بالتفصيل.");
        const mapsPattern = /^https:\/\/(www\.)?(google\.[^/]+\/maps|maps\.google\.[^/]+|maps\.app\.goo\.gl)(\/|$|\?)/i;
        if (!mapsPattern.test(clinicMapsUrl))
            throw new Error("يرجى إدخال رابط Google Maps صحيح يبدأ بـ https://.");
        setText("doctorMessage", "جارٍ حفظ بيانات العيادة...");
        const clinicId = await findOrCreateClinic(clinicName, clinicAddress, clinicMapsUrl, clinicLatitude, clinicLongitude);
        const payload = {
            full_name: document.getElementById("doctorName").value.trim(),
            phone: document.getElementById("doctorPhone").value.trim(),
            email: document.getElementById("doctorEmail").value.trim(),
            password: document.getElementById("doctorPassword").value,
            specialty_id: document.getElementById("specialty").value,
            clinic_id: clinicId,
            qualification: document.getElementById("qualification").value.trim(),
            experience_years: Number(document.getElementById("experience").value || 0),
            consultation_fee: Number(document.getElementById("fee").value || 0),
            bio: document.getElementById("bio").value.trim(),
        };
        if (!payload.specialty_id)
            throw new Error("يرجى اختيار التخصص.");
        const response = await fetch(CREATE_DOCTOR_URL, {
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
            throw new Error(result.error || "فشل الطلب، رمز الحالة: " + response.status);
        let successMessage = "تم إنشاء حساب الطبيب وحفظ عنوان وموقع العيادة بنجاح.";
        if (photoFile) {
            setText("doctorMessage", "تم إنشاء الحساب. جارٍ رفع صورة الطبيب...");
            try {
                await uploadNewDoctorPhoto(result.doctor_id, photoFile);
                successMessage =
                    "تم إنشاء حساب الطبيب ورفع صورته وحفظ بيانات العيادة بنجاح.";
            }
            catch (photoError) {
                successMessage =
                    "تم إنشاء حساب الطبيب، لكن تعذر رفع الصورة: " +
                        portalErrorMessage(photoError);
            }
        }
        setText("doctorMessage", successMessage);
        document.getElementById("doctorForm").reset();
        adminPhotoState.selectedDoctorPhoto = null;
        if (adminPhotoState.doctorPhotoPreviewUrl) {
            URL.revokeObjectURL(adminPhotoState.doctorPhotoPreviewUrl);
            adminPhotoState.doctorPhotoPreviewUrl = null;
        }
        document.getElementById("doctorPhotoInfo").textContent =
            "ستظهر معاينة الصورة المختارة هنا.";
        await refreshDashboard();
    }
    catch (e) {
        setText("doctorMessage", "");
        setText("doctorError", portalErrorMessage(e) || "حدث خطأ أثناء إنشاء الطبيب.");
    }
    finally {
        button.disabled = false;
    }
});
