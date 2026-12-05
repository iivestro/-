"use strict";
function renderCenterManagement(doctors, appointments, patients) {
    const container = $("doctorsContainer");
    const pending = appointments.filter((a) => a.status === "pending").length;
    const confirmed = appointments.filter((a) => ["approved", "confirmed"].includes(a.status)).length;
    $("doctorsCount").textContent = String(doctors.length);
    $("appointmentsCount").textContent = String(appointments.length);
    $("pendingCount").textContent = String(pending);
    $("approvedCount").textContent = String(confirmed);
    container.innerHTML = "";
    if (!doctors.length) {
        container.textContent = "لا يوجد أطباء مسجلون في هذا المركز حالياً.";
        return;
    }
    const dayNames = [
        "الأحد",
        "الاثنين",
        "الثلاثاء",
        "الأربعاء",
        "الخميس",
        "الجمعة",
        "السبت",
    ];
    doctors.forEach((doctor) => {
        const card = document.createElement("section");
        card.className = "doctor-card";
        const heading = document.createElement("h3");
        heading.textContent = "د. " + doctor.full_name;
        const details = document.createElement("p");
        details.textContent =
            "الاختصاص: " +
                (doctor.specialty || "غير محدد") +
                " | المؤهل: " +
                (doctor.qualification || "غير محدد") +
                " | الخبرة: " +
                (doctor.experience_years ?? "غير محددة") +
                " | أجرة الكشف: " +
                (doctor.consultation_fee ?? "غير محددة") +
                " د.ع | الحالة: " +
                (doctor.is_active ? "فعال" : "موقوف");
        card.append(heading, details);
        const scheduleTitle = document.createElement("h4");
        scheduleTitle.textContent = "دوام الطبيب والحد اليومي";
        card.append(scheduleTitle);
        const scheduleBox = document.createElement("div");
        scheduleBox.className = "appointment-info";
        const scheduleStatus = document.createElement("p");
        scheduleStatus.className = "muted";
        scheduleStatus.textContent = "جارٍ تحميل الدوام...";
        scheduleBox.append(scheduleStatus);
        card.append(scheduleBox);
        const appointmentTitle = document.createElement("h4");
        appointmentTitle.textContent = "طلبات وحجوزات المراجعين";
        card.append(appointmentTitle);
        const rows = appointments.filter((a) => a.center_doctor_id === doctor.id);
        if (!rows.length) {
            const empty = document.createElement("p");
            empty.textContent = "لا توجد حجوزات لهذا الطبيب.";
            card.append(empty);
        }
        rows.forEach((a) => {
            const patient = a;
            const box = document.createElement("div");
            box.className = "appointment";
            const who = document.createElement("strong");
            who.textContent = "المراجع: " + (patient.patient_name || "غير معروف");
            const when = document.createElement("p");
            const requestedDay = a.appointment_at
                ? new Intl.DateTimeFormat("en-CA", {
                    timeZone: "Asia/Baghdad",
                    year: "numeric",
                    month: "2-digit",
                    day: "2-digit",
                }).format(new Date(a.appointment_at))
                : a.requested_date;
            when.textContent = a.appointment_at
                ? "موعد المراجع: " +
                    centerDayLabel(requestedDay) +
                    "، الساعة " +
                    new Date(a.appointment_at).toLocaleTimeString("ar-IQ", {
                        timeZone: "Asia/Baghdad",
                        hour: "2-digit",
                        minute: "2-digit",
                    })
                : "اليوم المطلوب: " +
                    centerDayLabel(a.requested_date) +
                    " — بانتظار تحديد الساعة";
            const status = document.createElement("p");
            status.textContent =
                "الحالة: " +
                    ({
                        pending: "قيد الانتظار",
                        approved: "مقبول سابقاً",
                        confirmed: "مؤكد",
                        completed: "مكتمل",
                        rejected: "مرفوض",
                        cancelled: "ملغي",
                    }[a.status] || a.status);
            const notes = document.createElement("p");
            notes.textContent = "ملاحظات: " + (a.notes || "لا توجد");
            box.append(who, when, status, notes);
            if (a.rejection_reason) {
                const reason = document.createElement("p");
                reason.textContent = "سبب الرفض: " + a.rejection_reason;
                box.append(reason);
            }
            if (a.status === "pending" ||
                a.status === "approved" ||
                a.status === "confirmed") {
                const actions = document.createElement("div");
                actions.className = "appointment-actions";
                const set = document.createElement("button");
                set.type = "button";
                set.textContent =
                    a.status === "pending" ? "موافقة وتحديد الساعة" : "تغيير الموعد";
                set.onclick = () => decideCenterAppointment(a, a.status === "pending" ? "confirm" : "reschedule");
                actions.append(set);
                if (a.status === "pending") {
                    const reject = document.createElement("button");
                    reject.type = "button";
                    reject.className = "btn btn-danger";
                    reject.textContent = "رفض";
                    reject.onclick = () => decideCenterAppointment(a, "reject");
                    actions.append(reject);
                }
                if (a.appointment_at && new Date(a.appointment_at) <= new Date()) {
                    const complete = document.createElement("button");
                    complete.type = "button";
                    complete.textContent = "تسجيل الزيارة مكتملة";
                    complete.onclick = () => decideCenterAppointment(a, "complete");
                    actions.append(complete);
                }
                box.append(actions);
            }
            card.append(box);
        });
        container.append(card);
        loadCenterDoctorScheduleEditor(doctor, scheduleBox, scheduleStatus).catch(() => { scheduleStatus.textContent = "تعذر تحميل الجدول. حاول مجدداً."; });
    });
}
