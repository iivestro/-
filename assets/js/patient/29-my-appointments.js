"use strict";
async function loadMyAppointments() {
    const { data: { user }, } = await db.auth.getUser();
    if (!user)
        return;
    const list = el("myAppointmentsList");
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
            haderServiceRpc(db, "home_service_directory"),
            needsHomeQueue
                ? haderServiceRpc(db, "home_service_patient_queue_positions")
                : Promise.resolve({ data: [], error: null }),
        ]);
        homeProviders = new Map((providerResult.data || []).map((p) => [p.id, p]));
        homeQueueMap = new Map((homeQueueResult.data || []).map((q) => [q.request_id, q]));
    }
    if (!oldRows.length && !centerRows.length && !homeRows.length) {
        list.textContent = homeRequestsResult.error
            ? "تعذر تحميل طلبات التمريض والمختبر. حاول تحديث الصفحة."
            : "ليس لديك حجوزات أو طلبات حالياً.";
        return;
    }
    list.replaceChildren();
    if (homeRequestsResult.error) {
        const warning = document.createElement("p");
        warning.className = "status-box status-pending";
        warning.textContent = "تعذر تحميل طلبات التمريض والمختبر حالياً.";
        list.append(warning);
    }
    oldRows.forEach((a) => {
        const card = document.createElement("article");
        card.className = "doctor";
        const doc = a.doctors?.profiles;
        const title = document.createElement("strong");
        title.textContent = "طبيب مستقل: " + (doc?.full_name || "غير معروف");
        const date = document.createElement("p");
        date.textContent = patientAppointmentDayTime(a.appointment_at, a.requested_date);
        const status = document.createElement("p");
        status.textContent = "حالة الحجز: " + appointmentStatus(a.status);
        card.append(title, date, status);
        appendQueuePosition(card, queueMap, "doctor", a.id);
        if (a.rejection_reason) {
            const reason = document.createElement("p");
            reason.textContent = "سبب الرفض: " + a.rejection_reason;
            card.append(reason);
        }
        if (["pending", "approved", "confirmed"].includes(a.status)) {
            const cancel = document.createElement("button");
            cancel.type = "button";
            cancel.className = "secondary";
            cancel.textContent = "إلغاء الطلب";
            cancel.onclick = () => cancelIndependentAppointment(a.id, cancel);
            card.append(cancel);
        }
        list.append(card);
    });
    centerRows.forEach((a) => {
        const card = document.createElement("article");
        card.className = "doctor";
        const title = document.createElement("strong");
        title.textContent =
            "مركز طبي: " +
                (a.medical_centers?.name || "غير معروف") +
                " — " +
                (a.center_doctors?.full_name || "الطبيب");
        const date = document.createElement("p");
        date.textContent = patientAppointmentDayTime(a.appointment_at, a.requested_date);
        const status = document.createElement("p");
        status.textContent = "حالة الطلب: " + appointmentStatus(a.status);
        card.append(title, date, status);
        appendQueuePosition(card, queueMap, "center", a.id);
        if (a.rejection_reason) {
            const reason = document.createElement("p");
            reason.className = "status-box status-rejected";
            reason.textContent = "سبب الرفض: " + a.rejection_reason;
            card.append(reason);
        }
        if (["pending", "approved", "confirmed"].includes(a.status)) {
            const cancel = document.createElement("button");
            cancel.type = "button";
            cancel.className = "secondary";
            cancel.textContent = "إلغاء الطلب";
            cancel.onclick = () => cancelCenterAppointment(a.id, cancel);
            card.append(cancel);
        }
        list.append(card);
    });
    homeRows.forEach((r) => {
        const provider = homeProviders.get(r.provider_id);
        const serviceLabel = provider?.kind === "laboratory"
            ? "طلب مختبر منزلي"
            : provider?.kind === "nurse"
                ? provider.gender === "female"
                    ? "طلب ممرضة منزلية"
                    : "طلب ممرض منزلي"
                : "طلب خدمة منزلية";
        const card = document.createElement("article");
        card.className = "doctor";
        const title = document.createElement("strong");
        title.textContent =
            serviceLabel +
                (provider?.display_name ? " — " + provider.display_name : "");
        const description = document.createElement("p");
        description.textContent =
            "الخدمة المطلوبة: " + (r.description || "غير محددة");
        const status = document.createElement("p");
        status.className =
            "status-box " +
                (["pending", "quoted"].includes(r.status)
                    ? "status-pending"
                    : r.status === "cancelled"
                        ? "status-rejected"
                        : "");
        status.textContent = "حالة الطلب: " + homeServiceStatus(r.status);
        card.append(title, description, status);
        const requestDate = r.arrival_date
            ? new Date(String(r.arrival_date) + "T12:00:00")
            : r.scheduled_at
                ? new Date(r.scheduled_at)
                : null;
        const date = document.createElement("p");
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
            date.textContent =
                "موعد الخدمة: " +
                    day +
                    (time ? "، الساعة " + time : "، بانتظار تحديد الساعة");
        }
        else {
            date.textContent = "موعد الخدمة: بانتظار تحديد الموعد";
        }
        card.append(date);
        if (r.quoted_price !== null) {
            const price = document.createElement("p");
            price.textContent =
                "السعر المعروض: " +
                    Number(r.quoted_price).toLocaleString("ar-IQ") +
                    " د.ع";
            card.append(price);
        }
        const homeQueue = homeQueueMap.get(r.id);
        if (homeQueue) {
            const queue = document.createElement("p");
            queue.textContent =
                "دورك رقم " +
                    homeQueue.queue_position +
                    " — قبلك " +
                    homeQueue.patients_ahead +
                    " مراجع.";
            card.append(queue);
        }
        if (r.status === "quoted") {
            const offer = document.createElement("p");
            offer.className = "muted";
            offer.textContent =
                "افتح طلبات الخدمات المنزلية لمراجعة العرض والرد عليه.";
            card.append(offer);
        }
        list.append(card);
    });
}
