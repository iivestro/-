"use strict";
/* إدارة مواعيد استقبال المندوبين */
function formatRepDate(dateValue) {
    if (!dateValue)
        return "غير محدد";
    const d = new Date(dateValue + "T12:00:00");
    return d.toLocaleDateString("ar-IQ", {
        year: "numeric",
        month: "long",
        day: "numeric",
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
    const date = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + offset));
    return (date.getUTCFullYear() +
        "-" +
        String(date.getUTCMonth() + 1).padStart(2, "0") +
        "-" +
        String(date.getUTCDate()).padStart(2, "0"));
}
function baghdadDayLabel(value) {
    const day = String(value || "").slice(0, 10);
    return day === baghdadDateOffset(0)
        ? "اليوم"
        : day === baghdadDateOffset(1)
            ? "غداً"
            : day || "غير محدد";
}
function baghdadAppointmentLabel(appointmentAt, requestedDate) {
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
    return ("الموعد: " +
        baghdadDayLabel(day) +
        "، الساعة " +
        new Date(appointmentAt).toLocaleTimeString("ar-IQ", {
            timeZone: "Asia/Baghdad",
            hour: "2-digit",
            minute: "2-digit",
        }));
}
function formatRepTime(timeValue) {
    return timeValue ? timeValue.slice(0, 5) : "غير محدد";
}
async function addRepVisitSlot() {
    if (!doctorState.currentDoctorId)
        return;
    const start = document.getElementById("repSlotStart").value;
    const end = document.getElementById("repSlotEnd").value;
    const capacity = Number(document.getElementById("repSlotCapacity").value);
    const button = document.getElementById("addRepSlotButton");
    if (!start || !end) {
        showMessage("repSlotStatus", "حدد وقت البداية والنهاية.");
        return;
    }
    if (start >= end) {
        showMessage("repSlotStatus", "وقت النهاية يجب أن يكون بعد وقت البداية.");
        return;
    }
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 30) {
        showMessage("repSlotStatus", "عدد المندوبين يجب أن يكون بين 1 و30.");
        return;
    }
    button.disabled = true;
    showMessage("repSlotStatus", "جارٍ إضافة استقبال اليوم...");
    try {
        const { error } = await haderServiceRpc(db, "doctor_create_rep_visit_slot", { p_start_time: start, p_end_time: end, p_capacity: capacity });
        if (error)
            throw error;
        showMessage("repSlotStatus", "تمت إضافة فترة استقبال اليوم.");
        await loadRepManagement();
    }
    catch (error) {
        showMessage("repSlotStatus", "تعذرت إضافة الفترة: " + portalErrorMessage(error));
    }
    finally {
        button.disabled = false;
    }
}
async function loadRepManagement() {
    if (!doctorState.currentDoctorId || doctorState.repManagementLoading)
        return;
    doctorState.repManagementLoading = true;
    try {
        await Promise.all([loadRepVisitSlots(), loadRepBookings()]);
    }
    finally {
        doctorState.repManagementLoading = false;
    }
}
async function loadRepVisitSlots() {
    if (!doctorState.currentDoctorId)
        return;
    const container = document.getElementById("repSlotsList");
    container.innerHTML =
        '<div class="rep-empty">جارٍ تحميل مواعيد اليوم...</div>';
    const { data: slots, error } = await db
        .from("rep_visit_slots")
        .select("id,doctor_id,visit_date,start_time,end_time,capacity,is_open,created_at")
        .eq("doctor_id", doctorState.currentDoctorId)
        .eq("visit_date", baghdadDateOffset(0))
        .order("start_time", { ascending: true });
    if (error) {
        container.replaceChildren();
        const box = document.createElement("div");
        box.className = "rep-empty";
        box.textContent = "تعذر تحميل مواعيد المندوبين: " + error.message;
        container.append(box);
        return;
    }
    if (!slots || !slots.length) {
        container.innerHTML =
            '<div class="rep-empty">لا توجد فترات استقبال لليوم. أضف وقت البداية والنهاية.</div>';
        return;
    }
    const ids = slots.map((s) => s.id);
    const { data: bookings } = await db
        .from("rep_appointments")
        .select("id,slot_id,status")
        .in("slot_id", ids);
    const counts = {};
    (bookings || []).forEach((b) => {
        if (b.status !== "rejected" && b.status !== "cancelled")
            counts[b.slot_id] = (counts[b.slot_id] || 0) + 1;
    });
    container.replaceChildren();
    slots.forEach((slot) => {
        const card = document.createElement("article");
        card.className = "appointment";
        const title = document.createElement("h4");
        title.textContent = "استقبال المندوبين اليوم";
        const time = document.createElement("p");
        time.textContent =
            "من " +
                formatRepTime(slot.start_time) +
                " إلى " +
                formatRepTime(slot.end_time);
        const capacity = document.createElement("p");
        capacity.textContent =
            "عدد الحجوزات: " + (counts[slot.id] || 0) + " من " + slot.capacity;
        const status = document.createElement("span");
        status.className = "tag";
        status.textContent = slot.is_open ? "مفتوح للحجز" : "مغلق";
        const actions = document.createElement("div");
        actions.className = "actions";
        actions.appendChild(makeActionButton(slot.is_open ? "إغلاق الفترة" : "فتح الفترة", slot.is_open ? "reject" : "complete", () => toggleRepSlot(slot.id, !slot.is_open)));
        card.append(title, time, capacity, status, actions);
        container.append(card);
    });
}
async function toggleRepSlot(slotId, openState) {
    if (!doctorState.currentDoctorId)
        return;
    if (!confirm(openState
        ? "هل تريد فتح هذا الموعد لاستقبال طلبات المندوبين؟"
        : "هل تريد إغلاق هذا الموعد؟"))
        return;
    showMessage("repSlotStatus", "جارٍ تحديث حالة الموعد...");
    const { data, error } = await db
        .from("rep_visit_slots")
        .update({ is_open: openState })
        .eq("id", slotId)
        .eq("doctor_id", doctorState.currentDoctorId)
        .select("id");
    if (error) {
        showMessage("repSlotStatus", "تعذر تحديث الموعد: " + error.message);
        return;
    }
    if (!data || data.length === 0) {
        showMessage("repSlotStatus", "لم يتم تعديل الموعد. تحقق من صلاحيات قاعدة البيانات.");
        return;
    }
    showMessage("repSlotStatus", openState ? "تم فتح الموعد." : "تم إغلاق الموعد.");
    await loadRepVisitSlots();
}
/* إدارة طلبات زيارات المندوبين */
async function loadRepBookings() {
    if (!doctorState.currentDoctorId)
        return;
    const container = document.getElementById("repBookingsList");
    container.innerHTML = "";
    showMessage("repBookingsStatus", "جارٍ تحميل طلبات المندوبين...");
    const { data: appointments, error } = await haderServiceRpc(db, "doctor_rep_appointment_details_v2");
    if (error) {
        showMessage("repBookingsStatus", "تعذر تحميل بيانات المندوبين: " + error.message);
        return;
    }
    if (!appointments || appointments.length === 0) {
        showMessage("repBookingsStatus", "لا توجد طلبات زيارات من المندوبين حالياً.");
        container.innerHTML =
            '<div class="rep-empty">ستظهر طلبات المندوبين هنا عند حجزهم موعداً.</div>';
        return;
    }
    showMessage("repBookingsStatus", "عدد طلبات الزيارات: " + appointments.length);
    appointments.forEach((item) => {
        const card = document.createElement("article");
        card.className = "appointment";
        const title = document.createElement("h4");
        title.textContent = item.rep_name || "مندوب غير معروف";
        const age = document.createElement("p");
        age.textContent =
            "العمر: " + (item.rep_age != null ? item.rep_age + " سنة" : "غير مسجل");
        const company = document.createElement("p");
        company.textContent =
            "اسم جهة العمل: " + (item.employer_name || "غير محددة");
        const type = document.createElement("p");
        type.textContent =
            "نوع جهة العمل: " +
                (item.employer_type === "scientific_office"
                    ? "مكتب علمي"
                    : item.employer_type === "company"
                        ? "شركة"
                        : "غير محدد");
        const governorate = document.createElement("p");
        governorate.textContent = "المحافظة: " + (item.governorate || "غير محددة");
        const visitDate = document.createElement("p");
        visitDate.textContent = "موعد الزيارة: " + baghdadDayLabel(item.visit_date);
        const visitTime = document.createElement("p");
        visitTime.textContent = item.visit_at
            ? "وقت دخول المندوب: " +
                new Date(item.visit_at).toLocaleTimeString("ar-IQ", {
                    timeZone: "Asia/Baghdad",
                    hour: "2-digit",
                    minute: "2-digit",
                })
            : "الفترة المتاحة: " +
                formatRepTime(item.start_time) +
                " إلى " +
                formatRepTime(item.end_time);
        const notes = document.createElement("p");
        notes.textContent = "ملاحظات المندوب: " + (item.notes || "لا توجد ملاحظات");
        const status = document.createElement("span");
        status.className = "tag";
        status.textContent = statusArabic(item.status);
        const actions = document.createElement("div");
        actions.className = "actions";
        if (item.status === "pending") {
            actions.appendChild(makeActionButton("قبول وتحديد وقت الدخول", "complete", () => updateRepAppointment(item, "approved")));
            actions.appendChild(makeActionButton("رفض الطلب", "reject", () => updateRepAppointment(item, "rejected")));
        }
        else if (item.status === "approved" || item.status === "confirmed") {
            actions.appendChild(makeActionButton("تسجيل الزيارة مكتملة", "complete", () => updateRepAppointment(item, "completed")));
        }
        card.append(title, age, company, type, governorate, visitDate, visitTime, notes, status, actions);
        container.appendChild(card);
    });
}
function openRepVisitTimePicker(date, startValue, endValue) {
    return new Promise((resolve) => {
        const overlay = document.createElement("div");
        overlay.className = "appointment-picker-overlay";
        overlay.innerHTML =
            '<form class="appointment-picker" role="dialog" aria-modal="true"><div class="appointment-picker-head"><div class="appointment-picker-icon">◷</div><div><h3>تحديد وقت دخول المندوب</h3><p>اختر ساعة ضمن فترة استقبال اليوم</p></div></div><label for="repVisitPickerTime">ساعة الدخول</label><input id="repVisitPickerTime" type="time" required><p class="appointment-picker-error" aria-live="polite"></p><div class="appointment-picker-actions"><button type="submit">قبول الزيارة</button><button type="button" class="picker-cancel">إلغاء</button></div></form>';
        const form = overlay.querySelector("form"), timeInput = overlay.querySelector("#repVisitPickerTime"), error = overlay.querySelector(".appointment-picker-error");
        if (!form || !timeInput || !error)
            return resolve(null);
        const startTime = formatRepTime(startValue), endTime = formatRepTime(endValue);
        const baghdadNow = () => new Intl.DateTimeFormat("en-GB", {
            timeZone: "Asia/Baghdad",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
        }).format(new Date(Date.now() + 60000));
        let minTime = startTime;
        if (baghdadNow() > minTime)
            minTime = baghdadNow();
        timeInput.min = minTime;
        timeInput.max = endTime;
        timeInput.value = minTime;
        const submit = form.querySelector('button[type="submit"]');
        if (!submit)
            return resolve(null);
        if (minTime >= endTime) {
            error.textContent = "لا توجد ساعة مستقبلية ضمن فترة الاستقبال.";
            submit.disabled = true;
        }
        const close = (value) => {
            overlay.remove();
            resolve(value);
        };
        form.addEventListener("submit", (event) => {
            event.preventDefault();
            const time = timeInput.value;
            if (!time || time < minTime || time >= endTime) {
                error.textContent = "اختر ساعة مستقبلية داخل فترة الاستقبال.";
                return;
            }
            const localDate = new Date(baghdadDateOffset(0) + "T" + time + ":00+03:00");
            if (Number.isNaN(localDate.getTime()) || localDate <= new Date()) {
                error.textContent = "اختر وقتاً مستقبلياً اليوم.";
                return;
            }
            close(localDate.toISOString());
        });
        form
            .querySelector(".picker-cancel")
            ?.addEventListener("click", () => close(null));
        overlay.addEventListener("click", (event) => {
            if (event.target === overlay)
                close(null);
        });
        document.body.append(overlay);
        timeInput.focus();
    });
}
async function updateRepAppointment(item, newStatus) {
    if (!doctorState.currentDoctorId)
        return;
    let visitAt = null;
    if (newStatus === "approved") {
        const picked = await openRepVisitTimePicker(item.visit_date, item.start_time, item.end_time);
        if (!picked)
            return;
        visitAt = picked;
    }
    const labels = {
        approved: "قبول طلب الزيارة",
        rejected: "رفض طلب الزيارة",
        completed: "تسجيل الزيارة كمكتملة",
    };
    if (!labels[newStatus])
        return;
    if (newStatus !== "approved" &&
        !confirm("هل تريد " + labels[newStatus] + "؟"))
        return;
    showMessage("repBookingsStatus", "جارٍ تحديث حالة الطلب...");
    const { data, error } = await haderServiceRpc(db, "doctor_update_rep_appointment", {
        p_appointment_id: item.appointment_id,
        p_new_status: newStatus,
        p_visit_at: visitAt,
    });
    if (error) {
        showMessage("repBookingsStatus", "تعذر تحديث الطلب: " + error.message);
        return;
    }
    if (data === false) {
        showMessage("repBookingsStatus", "لم يتم تحديث الطلب. قد لا تملك صلاحية تنفيذ هذا الإجراء.");
        return;
    }
    showMessage("repBookingsStatus", "تم تحديث حالة طلب المندوب بنجاح.");
    await loadRepManagement();
}
async function logoutDoctor() {
    if (doctorState.appointmentsRefreshTimer) {
        clearInterval(doctorState.appointmentsRefreshTimer);
        doctorState.appointmentsRefreshTimer = null;
    }
    doctorState.currentDoctorId = null;
    await db.auth.signOut();
    location.reload();
}
db.auth.getSession().then(({ data, error }) => {
    if (error) {
        showMessage("loginStatus", "تعذر التحقق من جلسة الدخول.");
        return;
    }
    if (data.session)
        return loadDoctor();
}).catch(() => showMessage("loginStatus", "تعذر التحقق من جلسة الدخول."));
