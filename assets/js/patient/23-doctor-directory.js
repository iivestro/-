"use strict";
async function loadDoctors(centerId = null) {
    if (centerId) {
        await loadCenterDoctors(centerId);
        return;
    }
    const list = el("doctorList");
    list.textContent = "جاري تحميل الأطباء...";
    const { data: doctors, error } = await db
        .from("doctors")
        .select("id,profile_id,qualification,experience_years,consultation_fee,bio,photo_url,profiles!doctors_profile_id_fkey(full_name,role,approval_status),specialties(name_ar),clinics(name,address,phone,maps_url,latitude,longitude)")
        .overrideTypes();
    if (error) {
        list.textContent = "تعذر تحميل الأطباء: " + error.message;
        return;
    }
    if (!doctors || doctors.length === 0) {
        list.textContent = "لا توجد سجلات أطباء حالياً.";
        return;
    }
    const visible = doctors.filter((d) => d.profiles?.role === "doctor" &&
        d.profiles?.approval_status === "approved");
    if (!visible.length) {
        list.textContent = "لا يوجد أطباء معتمدون للعرض حالياً.";
        return;
    }
    let locatedCount = 0;
    const origin = patientState.patientLocation;
    if (origin) {
        visible.sort((first, second) => {
            const firstCoordinates = clinicCoordinates(first.clinics), secondCoordinates = clinicCoordinates(second.clinics);
            if (!firstCoordinates && !secondCoordinates)
                return 0;
            if (!firstCoordinates)
                return 1;
            if (!secondCoordinates)
                return -1;
            return (distanceBetweenKm(origin, firstCoordinates) -
                distanceBetweenKm(origin, secondCoordinates));
        });
        locatedCount = visible.filter((d) => clinicCoordinates(d.clinics)).length;
        el("nearestDoctorStatus").textContent = locatedCount
            ? "تم ترتيب " +
                locatedCount +
                " طبيباً حسب الأقرب. الأطباء دون إحداثيات دقيقة يظهرون في نهاية القائمة."
            : "لم تُسجل إحداثيات مواقع العيادات بعد؛ أضفها من لوحة الإدارة لتفعيل الترتيب حسب القرب.";
    }
    list.innerHTML = "";
    visible.forEach((d) => {
        const profile = d.profiles;
        if (!profile)
            return;
        const item = document.createElement("article");
        item.className = "doctor";
        item.dataset.name = normalizeSearch(profile.full_name || "");
        item.dataset.specialty = normalizeSearch(d.specialties?.name_ar || "");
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
        title.textContent = profile.full_name || "طبيب";
        specialty.className = "doctor-specialty";
        specialty.textContent = d.specialties?.name_ar || "اختصاص غير محدد";
        subline.className = "doctor-subline";
        const clinicLocation = clinicCoordinates(d.clinics);
        const distance = patientState.patientLocation && clinicLocation
            ? distanceBetweenKm(patientState.patientLocation, clinicLocation)
            : null;
        subline.textContent =
            distance !== null
                ? "يبعد عنك " + formatDistance(distance) + " · طبيب معتمد"
                : "طبيب معتمد";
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
        info("العيادة", d.clinics?.name);
        info("العنوان", d.clinics?.address);
        if (d.clinics?.maps_url) {
            try {
                const mapUrl = new URL(d.clinics.maps_url);
                if (mapUrl.protocol === "https:" || mapUrl.protocol === "http:") {
                    const mapLink = document.createElement("a");
                    mapLink.href = mapUrl.href;
                    mapLink.target = "_blank";
                    mapLink.rel = "noopener noreferrer";
                    mapLink.textContent = "فتح موقع العيادة على الخريطة";
                    details.append(mapLink);
                }
            }
            catch { }
        }
        if (d.bio) {
            const p = document.createElement("p");
            p.className = "muted";
            p.textContent = d.bio;
            details.append(p);
        }
        const book = document.createElement("button");
        book.type = "button";
        book.textContent = "اختيار الطبيب وحجز موعد";
        book.onclick = () => selectDoctor(d, profile.full_name || "طبيب");
        details.append(book);
        toggle.onclick = () => {
            const opening = details.classList.contains("hidden");
            details.classList.toggle("hidden");
            toggle.setAttribute("aria-expanded", String(opening));
        };
        item.append(toggle, details);
        list.append(item);
    });
    filterDoctors();
}
