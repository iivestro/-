"use strict";
async function loadCenterDoctors(centerId) {
    const list = el("doctorList");
    list.textContent = "جاري تحميل أطباء المركز...";
    const { data: doctors, error } = await db
        .from("center_doctors")
        .select("id,center_id,profile_id,full_name,specialty,qualification,experience_years,consultation_fee,bio,photo_url,is_active,profiles!center_doctors_profile_id_fkey(role,approval_status)")
        .eq("center_id", centerId)
        .eq("is_active", true)
        .order("full_name")
        .overrideTypes();
    if (error) {
        list.textContent = "تعذر تحميل أطباء المركز: " + error.message;
        return;
    }
    if (!doctors?.length) {
        list.textContent = "لا يوجد أطباء نشطون في هذا المركز حالياً.";
        return;
    }
    const visible = doctors.filter((d) => d.profile_id &&
        d.profiles?.role === "doctor" &&
        d.profiles?.approval_status === "approved");
    if (!visible.length) {
        list.textContent = "لا يوجد أطباء معتمدون للعرض حالياً.";
        return;
    }
    list.innerHTML = "";
    for (const d of visible) {
        const item = document.createElement("article");
        item.className = "doctor";
        item.dataset.name = normalizeSearch(d.full_name || "");
        item.dataset.specialty = normalizeSearch(d.specialty || "");
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "doctor-toggle";
        const photo = document.createElement("img");
        photo.className = "doctor-photo";
        photo.alt = "صورة الطبيب";
        photo.loading = "lazy";
        photo.src = d.photo_url || DEFAULT_DOCTOR_PHOTO;
        photo.onerror = () => {
            photo.onerror = null;
            photo.src = DEFAULT_DOCTOR_PHOTO;
        };
        const area = document.createElement("div"), title = document.createElement("strong"), specialty = document.createElement("div"), subline = document.createElement("span");
        area.className = "doctor-summary";
        title.className = "doctor-name";
        title.textContent = d.full_name || "طبيب";
        specialty.className = "doctor-specialty";
        specialty.textContent = d.specialty || "اختصاص غير محدد";
        subline.className = "doctor-subline";
        subline.textContent = "ضمن كادر المركز";
        area.append(title, specialty, subline);
        toggle.append(photo, area);
        toggle.setAttribute("aria-expanded", "false");
        const details = document.createElement("div");
        details.className = "doctor-details hidden";
        const info = (label, value) => {
            const p = document.createElement("div");
            p.className = "info";
            p.textContent = label + ": " + (value ?? "غير محدد");
            details.append(p);
        };
        info("المؤهل العلمي", d.qualification);
        info("سنوات الخبرة", d.experience_years);
        info("أجور الاستشارة", d.consultation_fee);
        if (d.bio) {
            const p = document.createElement("p");
            p.className = "muted";
            p.textContent = d.bio;
            details.append(p);
        }
        const book = document.createElement("button");
        book.type = "button";
        book.textContent = "اختيار الطبيب وطلب موعد";
        book.onclick = () => selectCenterDoctor(d);
        details.append(book);
        toggle.onclick = () => details.classList.toggle("hidden");
        item.append(toggle, details);
        list.append(item);
    }
    filterDoctors();
}
