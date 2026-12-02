"use strict";
function hideAllViews() {
    closeHaderBooking();
    stopPatientEmergencyPolling();
    [
        "status",
        "portalChoices",
        "emergencyChat",
        "centers",
        "doctors",
        "myAppointments",
        "patientMedicalRecord",
    ].forEach((id) => el(id).classList.add("hidden"));
    el("myBookingsButton").classList.add("hidden");
}
function backToPortals() {
    closeHaderBooking();
    stopPatientEmergencyPolling();
    currentCenterId = null;
    el("emergencyChat").classList.add("hidden");
    el("centers").classList.add("hidden");
    el("doctors").classList.add("hidden");
    el("myAppointments").classList.add("hidden");
    el("patientMedicalRecord").classList.add("hidden");
    el("portalChoices").classList.remove("hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
}
function openPatientMedicalRecord() {
    currentCenterId = null;
    el("portalChoices").classList.add("hidden");
    el("emergencyChat").classList.add("hidden");
    el("centers").classList.add("hidden");
    el("doctors").classList.add("hidden");
    el("myAppointments").classList.add("hidden");
    el("patientMedicalRecord").classList.remove("hidden");
    const dateInput = el("medicalRecordDate");
    if (dateInput && !dateInput.value)
        dateInput.value = baghdadDateOffset(0);
    Promise.all([loadMedicalHistory(), loadMedicalRecords()]);
    window.scrollTo({ top: 0, behavior: "smooth" });
}
function backFromMedicalRecord() {
    el("patientMedicalRecord").classList.add("hidden");
    backToPortals();
}
function openDoctorsPortal() {
    currentCenterId = null;
    previousView = "doctors";
    el("portalChoices").classList.add("hidden");
    el("centers").classList.add("hidden");
    el("doctors").classList.remove("hidden");
    el("doctorsTitle").textContent = "الأطباء المعتمدون";
    el("doctorsIntro").textContent =
        "استعرض الأطباء المعتمدين واحجز موعدك مع الطبيب مباشرة.";
    el("nearestDoctorToolbar").classList.remove("hidden");
    el("doctorSearch").value = "";
    loadDoctors();
    window.scrollTo({ top: 0, behavior: "smooth" });
}
function openCentersPortal() {
    closeHaderBooking();
    previousView = "centers";
    el("portalChoices").classList.add("hidden");
    el("doctors").classList.add("hidden");
    el("centers").classList.remove("hidden");
    loadMedicalCenters();
    window.scrollTo({ top: 0, behavior: "smooth" });
}
function backFromDoctors() {
    closeHaderBooking();
    if (currentCenterId) {
        currentCenterId = null;
        el("doctors").classList.add("hidden");
        el("centers").classList.remove("hidden");
    }
    else {
        backToPortals();
    }
}
function normalizeCenterSearch(value) {
    return String(value || "")
        .toLocaleLowerCase("ar")
        .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
        .replace(/[أإآ]/g, "ا")
        .replace(/ى/g, "ي")
        .replace(/ة/g, "ه")
        .replace(/\s+/g, " ")
        .trim();
}
function filterMedicalCenters() {
    const query = normalizeCenterSearch(el("centerSearch")?.value || "");
    const filtered = medicalCentersCache.filter((center) => {
        const searchable = [center.name, center.address, center.city, center.phone]
            .map(normalizeCenterSearch)
            .join(" ");
        return !query || searchable.includes(query);
    });
    renderMedicalCenters(filtered);
}
function renderMedicalCenters(centers) {
    const list = el("centerList"), empty = el("centerSearchEmpty"), info = el("centerSearchInfo");
    list.innerHTML = "";
    if (info)
        info.textContent = medicalCentersCache.length
            ? "عدد المراكز المطابقة: " +
                centers.length +
                " من " +
                medicalCentersCache.length
            : "";
    if (!centers.length) {
        list.classList.add("hidden");
        empty?.classList.remove("hidden");
        return;
    }
    list.classList.remove("hidden");
    empty?.classList.add("hidden");
    centers.forEach((center) => {
        const card = document.createElement("article");
        card.className = "center-card";
        const cover = document.createElement("div");
        cover.className = "center-cover";
        if (center.image_url) {
            const image = document.createElement("img");
            image.src = center.image_url;
            image.alt = "صورة " + (center.name || "المركز الطبي");
            image.loading = "lazy";
            image.onerror = () => {
                image.remove();
                cover.classList.add("center-cover-fallback");
                cover.textContent = "✚";
            };
            cover.append(image);
        }
        else {
            cover.classList.add("center-cover-fallback");
            cover.textContent = "✚";
        }
        const content = document.createElement("div");
        content.className = "center-content";
        const heading = document.createElement("div");
        heading.className = "center-heading";
        const title = document.createElement("h3");
        title.textContent = center.name || "مركز طبي";
        const kind = document.createElement("span");
        kind.className = "provider-kind";
        kind.textContent = "مركز طبي";
        heading.append(title, kind);
        const meta = document.createElement("div");
        meta.className = "center-meta";
        const addMeta = (icon, label, value) => {
            const row = document.createElement("div");
            row.className = "center-meta-row";
            const mark = document.createElement("span");
            mark.textContent = icon;
            const text = document.createElement("span");
            const strong = document.createElement("b");
            strong.textContent = label + " ";
            text.append(strong, document.createTextNode(value || "غير محدد"));
            row.append(mark, text);
            meta.append(row);
        };
        addMeta("⌖", "العنوان:", center.address || center.city);
        addMeta("☎", "الهاتف:", center.phone);
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "استعراض أطباء المركز ←";
        button.onclick = () => openCenterDoctors(center.id, center.name || "المركز الطبي");
        content.append(heading, meta, button);
        card.append(cover, content);
        list.appendChild(card);
    });
}
async function loadMedicalCenters() {
    const list = el("centerList");
    list.classList.remove("hidden");
    list.textContent = "جاري تحميل المراكز الطبية...";
    if (el("centerSearch"))
        el("centerSearch").value = "";
    if (el("centerSearchEmpty"))
        el("centerSearchEmpty").classList.add("hidden");
    if (el("centerSearchInfo"))
        el("centerSearchInfo").textContent = "";
    const { data: centers, error } = await db
        .from("medical_centers")
        .select("id,name,address,phone,city,maps_url,image_url")
        .eq("is_active", true)
        .order("name", { ascending: true });
    if (error) {
        medicalCentersCache = [];
        list.textContent = "تعذر تحميل المراكز الطبية: " + error.message;
        return;
    }
    medicalCentersCache = centers || [];
    if (!medicalCentersCache.length) {
        list.textContent = "لا توجد مراكز طبية متاحة حالياً.";
        return;
    }
    filterMedicalCenters();
}
async function openCenterDoctors(centerId, centerName) {
    currentCenterId = centerId;
    previousView = "centers";
    el("centers").classList.add("hidden");
    el("doctors").classList.remove("hidden");
    el("doctorsTitle").textContent = "أطباء " + centerName;
    el("doctorsIntro").textContent =
        "هذه قائمة الأطباء المرتبطين بهذا المركز. الحجز يتم مع الطبيب الذي تختاره.";
    el("nearestDoctorToolbar").classList.add("hidden");
    el("doctorSearch").value = "";
    await loadDoctors(centerId);
    window.scrollTo({ top: 0, behavior: "smooth" });
}
function normalizeSearch(value) {
    return String(value || "")
        .toLocaleLowerCase("ar")
        .normalize("NFD")
        .replace(/[\u064B-\u065F\u0670]/g, "")
        .replace(/ـ/g, "")
        .trim();
}
function clinicCoordinates(clinic) {
    if (!clinic || clinic.latitude == null || clinic.longitude == null)
        return null;
    const latitude = Number(clinic.latitude), longitude = Number(clinic.longitude);
    if (!Number.isFinite(latitude) ||
        latitude < -90 ||
        latitude > 90 ||
        !Number.isFinite(longitude) ||
        longitude < -180 ||
        longitude > 180)
        return null;
    return { latitude, longitude };
}
function distanceBetweenKm(first, second) {
    const radians = (value) => (value * Math.PI) / 180;
    const deltaLatitude = radians(second.latitude - first.latitude), deltaLongitude = radians(second.longitude - first.longitude);
    const a = Math.sin(deltaLatitude / 2) ** 2 +
        Math.cos(radians(first.latitude)) *
            Math.cos(radians(second.latitude)) *
            Math.sin(deltaLongitude / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function formatDistance(kilometers) {
    return kilometers < 1
        ? Math.max(1, Math.round(kilometers * 1000)) + " م"
        : kilometers.toFixed(1) + " كم";
}
function findNearestDoctor() {
    const button = el("nearestDoctorButton"), status = el("nearestDoctorStatus");
    if (!navigator.geolocation) {
        status.textContent = "المتصفح لا يدعم تحديد الموقع.";
        return;
    }
    button.disabled = true;
    status.textContent = "جارٍ تحديد موقعك...";
    navigator.geolocation.getCurrentPosition(async (position) => {
        patientLocation = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
        };
        el("doctorsTitle").textContent = "الأطباء الأقرب إليك";
        status.textContent = "تم تحديد موقعك. جارٍ ترتيب الأطباء...";
        try {
            await loadDoctors();
        }
        finally {
            button.disabled = false;
        }
    }, (error) => {
        button.disabled = false;
        status.textContent =
            error.code === 1
                ? "اسمح للمتصفح باستخدام موقعك ثم أعد المحاولة."
                : error.code === 3
                    ? "انتهت مهلة تحديد الموقع؛ حاول مرة أخرى."
                    : "تعذر تحديد موقعك حالياً.";
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
}
function filterDoctors() {
    const query = normalizeSearch(el("doctorSearch").value);
    const cards = [
        ...el("doctorList").querySelectorAll(".doctor[data-name]"),
    ];
    let visible = 0;
    cards.forEach((card) => {
        const match = !query ||
            (card.dataset.name ?? "").includes(query) ||
            (card.dataset.specialty ?? "").includes(query);
        card.classList.toggle("hidden", !match);
        if (match)
            visible++;
    });
    el("doctorSearchEmpty").classList.toggle("hidden", !query || visible > 0);
}
async function loadDoctors(centerId = null) {
    closeHaderBooking();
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
    const origin = patientLocation;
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
        const distance = patientLocation && clinicLocation
            ? distanceBetweenKm(patientLocation, clinicLocation)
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
async function loadCenterDoctors(centerId) {
    closeHaderBooking();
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
function closeHaderBooking() {
    if (typeof unmountHaderBooking === "function")
        unmountHaderBooking();
    el("booking")?.remove();
}
function selectCenterDoctor(doctor) {
    showHaderBooking({ kind: "center", id: doctor.id, centerId: doctor.center_id }, doctor.full_name || "الطبيب");
}
function selectDoctor(doctor, name) {
    showHaderBooking({ kind: "doctor", id: doctor.id }, name);
}
function showHaderBooking(target, name) {
    closeHaderBooking();
    const panel = document.createElement("div");
    panel.id = "booking";
    el("doctorList").prepend(panel);
    if (typeof React === "undefined" ||
        typeof ReactDOM === "undefined" ||
        typeof mountHaderBooking !== "function") {
        panel.textContent = "تعذر تحميل واجهة الحجز. أعد تحميل الصفحة.";
        return;
    }
    mountHaderBooking(panel, {
        name,
        days: [
            { label: "اليوم", value: baghdadDateOffset(0) },
            { label: "غداً", value: baghdadDateOffset(1) },
        ],
        loadSchedules: () => haderLoadBookingSchedules(db, target),
        submit: async (date, notes) => {
            await haderSubmitBooking(db, target, date, notes);
            // Refresh failures must not turn a successful insert into a failed request.
            void loadMyAppointments().catch(() => { });
        },
    });
}
function baghdadDateOffset(offset = 0) {
    const p = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Baghdad",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    })
        .formatToParts(new Date())
        .reduce((o, x) => ((o[x.type] = x.value), o), {});
    const d = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + offset));
    return (d.getUTCFullYear() +
        "-" +
        String(d.getUTCMonth() + 1).padStart(2, "0") +
        "-" +
        String(d.getUTCDate()).padStart(2, "0"));
}
function setPatientDayOptions(select) {
    select.replaceChildren(new Option("اليوم", baghdadDateOffset(0)), new Option("غداً", baghdadDateOffset(1)));
}
function baghdadDayLabel(value) {
    const date = String(value || "").slice(0, 10);
    return date === baghdadDateOffset(0)
        ? "اليوم"
        : date === baghdadDateOffset(1)
            ? "غداً"
            : date || "غير محدد";
}
function patientAppointmentDayTime(appointmentAt, requestedDate) {
    const day = appointmentAt
        ? new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Baghdad",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        }).format(new Date(appointmentAt))
        : requestedDate;
    if (!appointmentAt)
        return "اليوم المطلوب: " + baghdadDayLabel(day) + " — بانتظار تحديد الساعة";
    return ("موعدك: " +
        baghdadDayLabel(day) +
        "، الساعة " +
        new Date(appointmentAt).toLocaleTimeString("ar-IQ", {
            timeZone: "Asia/Baghdad",
            hour: "2-digit",
            minute: "2-digit",
        }));
}
function appendQueuePosition(card, queueMap, serviceType, appointmentId) {
    const queue = queueMap.get(serviceType + ":" + appointmentId);
    if (!queue)
        return;
    const item = document.createElement("p");
    item.className = "status-box status-pending";
    item.textContent =
        "دورك رقم " +
            queue.queue_position +
            " — قبلك " +
            queue.patients_ahead +
            " مراجع.";
    card.append(item);
}
let haderPatientBookingVersion = 0;
async function loadMyAppointments() {
    const version = ++haderPatientBookingVersion;
    const { data: { user }, } = await db.auth.getUser();
    if (!user || version !== haderPatientBookingVersion)
        return;
    const list = el("myAppointmentsList");
    if (typeof haderClearAppointmentRoots === "function")
        haderClearAppointmentRoots(list);
    list.textContent = "جاري تحميل الحجوزات...";
    const [oldResult, centerResult, queueResult, homeRequestsResult] = await Promise.all([
        db
            .from("appointments")
            .select("id,requested_date,appointment_at,status,notes,rejection_reason,doctors(profile_id,profiles!doctors_profile_id_fkey(full_name))")
            .eq("patient_id", user.id)
            .order("requested_date", { ascending: true })
            .overrideTypes(),
        db
            .from("center_appointments")
            .select("id,requested_date,appointment_at,status,notes,rejection_reason,center_doctors(full_name,specialty),medical_centers(name)")
            .eq("patient_id", user.id)
            .order("requested_date", { ascending: true })
            .overrideTypes(),
        db.rpc("patient_appointment_queue_data"),
        db
            .from("home_service_requests")
            .select("id,provider_id,description,status,quoted_price,arrival_date,arrival_time,scheduled_at,created_at")
            .eq("patient_id", user.id)
            .order("created_at", { ascending: false }),
    ]);
    if (version !== haderPatientBookingVersion)
        return;
    if (oldResult.error) {
        list.textContent =
            "تعذر تحميل حجوزات الأطباء المستقلين: " + oldResult.error.message;
        return;
    }
    if (centerResult.error) {
        list.textContent =
            "تعذر تحميل حجوزات المراكز الطبية: " + centerResult.error.message;
        return;
    }
    const oldRows = oldResult.data || [], centerRows = centerResult.data || [];
    const homeRows = homeRequestsResult.error
        ? []
        : homeRequestsResult.data || [];
    const positions = queueResult.data ?? [];
    const queueMap = new Map(positions.map((q) => [q.service_type + ":" + q.appointment_id, q]));
    let homeProviders = new Map(), homeQueueMap = new Map();
    if (homeRows.length) {
        const needsHomeQueue = homeRows.some((r) => ["confirmed", "en_route", "arrived"].includes(r.status));
        const [providerResult, homeQueueResult] = await Promise.all([
            db.rpc("home_service_directory"),
            needsHomeQueue
                ? db.rpc("home_service_patient_queue_positions")
                : Promise.resolve({ data: [], error: null }),
        ]);
        homeProviders = new Map((providerResult.data || []).map((p) => [p.id, p]));
        homeQueueMap = new Map((homeQueueResult.data || []).map((q) => [
            q.request_id,
            q,
        ]));
    }
    const queueText = (q) => q
        ? "دورك رقم " +
            q.queue_position +
            " — قبلك " +
            q.patients_ahead +
            " مراجع."
        : "";
    const canCancel = (a) => ["pending", "approved", "confirmed"].includes(a.status);
    const cards = [
        ...oldRows.map((a) => ({
            key: "doctor:" + a.id,
            id: a.id,
            kind: "doctor",
            title: "طبيب مستقل: " + (a.doctors?.profiles?.full_name || "غير معروف"),
            dateLabel: patientAppointmentDayTime(a.appointment_at, a.requested_date),
            statusLabel: "حالة الحجز: " + appointmentStatus(a.status),
            queue: queueText(queueMap.get("doctor:" + a.id)),
            rejection: a.rejection_reason,
            canCancel: canCancel(a),
        })),
        ...centerRows.map((a) => ({
            key: "center:" + a.id,
            id: a.id,
            kind: "center",
            title: "مركز طبي: " +
                (a.medical_centers?.name || "غير معروف") +
                " — " +
                (a.center_doctors?.full_name || "الطبيب"),
            dateLabel: patientAppointmentDayTime(a.appointment_at, a.requested_date),
            statusLabel: "حالة الطلب: " + appointmentStatus(a.status),
            queue: queueText(queueMap.get("center:" + a.id)),
            rejection: a.rejection_reason,
            canCancel: canCancel(a),
        })),
        ...homeRows.map((r) => {
            const provider = homeProviders.get(r.provider_id);
            const serviceLabel = provider?.kind === "laboratory"
                ? "طلب مختبر منزلي"
                : provider?.kind === "nurse"
                    ? provider.gender === "female"
                        ? "طلب ممرضة منزلية"
                        : "طلب ممرض منزلي"
                    : "طلب خدمة منزلية";
            const requestDate = r.arrival_date
                ? new Date(String(r.arrival_date) + "T12:00:00+03:00")
                : r.scheduled_at
                    ? new Date(r.scheduled_at)
                    : null;
            let dateLabel = "موعد الخدمة: بانتظار تحديد الموعد";
            if (requestDate && !Number.isNaN(requestDate.getTime())) {
                const day = new Intl.DateTimeFormat("ar-IQ", {
                    dateStyle: "medium",
                    timeZone: "Asia/Baghdad",
                }).format(requestDate);
                const time = r.arrival_time
                    ? String(r.arrival_time).slice(0, 5)
                    : r.scheduled_at
                        ? new Intl.DateTimeFormat("ar-IQ", {
                            hour: "2-digit",
                            minute: "2-digit",
                            timeZone: "Asia/Baghdad",
                        }).format(new Date(r.scheduled_at))
                        : "";
                dateLabel =
                    "موعد الخدمة: " +
                        day +
                        (time ? "، الساعة " + time : "، بانتظار تحديد الساعة");
            }
            return {
                key: "home:" + r.id,
                id: r.id,
                kind: "home",
                title: serviceLabel +
                    (provider?.display_name ? " — " + provider.display_name : ""),
                description: "الخدمة المطلوبة: " + (r.description || "غير محددة"),
                dateLabel,
                statusLabel: "حالة الطلب: " + homeServiceStatus(r.status),
                statusClass: "status-box " +
                    (["pending", "quoted"].includes(r.status)
                        ? "status-pending"
                        : r.status === "cancelled"
                            ? "status-rejected"
                            : ""),
                queue: queueText(homeQueueMap.get(r.id)),
                price: r.quoted_price == null
                    ? ""
                    : "السعر المعروض: " +
                        Number(r.quoted_price).toLocaleString("ar-IQ") +
                        " د.ع",
                offer: r.status === "quoted"
                    ? "افتح طلبات الخدمات المنزلية لمراجعة العرض والرد عليه."
                    : "",
                canCancel: false,
            };
        }),
    ];
    if (version !== haderPatientBookingVersion)
        return;
    if (typeof haderRenderPatientBookings !== "function" ||
        typeof React === "undefined" ||
        typeof ReactDOM === "undefined") {
        list.textContent = "تعذر تحميل واجهة الحجوزات. أعد تحميل الصفحة.";
        return;
    }
    haderRenderPatientBookings(list, cards, homeRequestsResult.error ? "تعذر تحميل طلبات التمريض والمختبر حالياً." : "", async (row, button) => {
        if (row.kind === "doctor")
            await cancelIndependentAppointment(row.id, button);
        else if (row.kind === "center")
            await cancelCenterAppointment(row.id, button);
    });
}
