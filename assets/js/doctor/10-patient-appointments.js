"use strict";
async function loadAppointments() {
    if ((!doctorState.currentDoctorId && !doctorState.currentCenterDoctorId) || doctorState.appointmentsLoading)
        return;
    if (doctorState.isCenterDoctor) {
        await loadCenterDoctorAppointments();
        return;
    }
    doctorState.appointmentsLoading = true;
    const list = document.getElementById("appointmentsList");
    try {
        list.innerHTML = "";
        showMessage("appointmentsStatus", "جارٍ تحديث الحجوزات...");
        const { data, error } = await haderLoadAppointmentDashboard(db, "doctor");
        if (error)
            throw error;
        const appointments = data || [];
        updateStatistics(appointments.map((x) => ({ status: x.appointment_status })));
        if (!appointments.length) {
            showMessage("appointmentsStatus", "لا توجد حجوزات حالياً.");
            return;
        }
        showMessage("appointmentsStatus", "عدد الحجوزات: " +
            appointments.length +
            " | آخر تحديث: " +
            new Date().toLocaleTimeString("ar-IQ"));
        appointments.forEach((item) => {
            const card = document.createElement("div");
            card.className = "appointment";
            card.dataset.appointmentStatus = item.appointment_status || "";
            const title = document.createElement("strong");
            title.textContent = "طلب موعد من: " + (item.patient_name || "مراجع");
            const requested = item.requested_date ||
                (item.appointment_at
                    ? new Date(item.appointment_at).toLocaleDateString("en-CA", {
                        timeZone: "Asia/Baghdad",
                    })
                    : "غير محدد");
            const date = document.createElement("p");
            date.textContent = baghdadAppointmentLabel(item.appointment_at, requested);
            const patient = document.createElement("p");
            patient.textContent =
                "العمر: " +
                    (item.patient_age ?? "غير محدد") +
                    " | المحافظة: " +
                    (item.patient_governorate || "غير محددة");
            const notes = document.createElement("p");
            notes.textContent =
                "ملاحظات: " + (item.appointment_notes || "لا توجد ملاحظات");
            const status = document.createElement("span");
            status.className = "tag";
            status.textContent = statusArabic(item.appointment_status);
            card.append(title, date, patient, notes, status);
            addBalsamMedicalRecordsButton(card, item.patient_id);
            if (item.rejection_reason) {
                const reason = document.createElement("p");
                reason.textContent = "سبب الرفض: " + item.rejection_reason;
                card.append(reason);
            }
            const actions = document.createElement("div");
            actions.className = "actions";
            if (item.appointment_status === "pending") {
                actions.appendChild(makeActionButton("تأكيد وتحديد الساعة", "", () => updateAppointment(item.appointment_id, "approved", item.requested_date)));
                actions.appendChild(makeActionButton("رفض الحجز", "reject", () => updateAppointment(item.appointment_id, "rejected")));
            }
            else if (item.appointment_status === "approved" ||
                item.appointment_status === "confirmed") {
                actions.appendChild(makeActionButton("تغيير الموعد", "secondary", () => updateAppointment(item.appointment_id, "reschedule", item.requested_date)));
                actions.appendChild(makeActionButton("إكمال الزيارة", "complete", () => updateAppointment(item.appointment_id, "completed")));
            }
            card.append(actions);
            list.appendChild(card);
        });
    }
    catch (error) {
        showMessage("appointmentsStatus", "تعذر تحميل الحجوزات: " + portalErrorMessage(error));
    }
    finally {
        doctorState.appointmentsLoading = false;
    }
}
async function loadCenterDoctorAppointments() {
    if (doctorState.appointmentsLoading)
        return;
    doctorState.appointmentsLoading = true;
    const list = document.getElementById("appointmentsList");
    try {
        showMessage("appointmentsStatus", "جارٍ تحميل حجوزات المركز...");
        const { data: rows, error } = await haderLoadAppointmentDashboard(db, "center");
        if (error)
            throw error;
        const mine = (rows || []).filter((x) => x.center_doctor_id === doctorState.currentCenterDoctorId);
        updateStatistics([]);
        list.innerHTML = "";
        if (!mine.length) {
            showMessage("appointmentsStatus", "لا توجد طلبات حجز لهذا الطبيب.");
            return;
        }
        showMessage("appointmentsStatus", "عدد الطلبات: " +
            mine.length +
            " | آخر تحديث: " +
            new Date().toLocaleTimeString("ar-IQ"));
        mine.forEach((item) => {
            const card = document.createElement("div");
            card.className = "appointment";
            card.dataset.appointmentStatus = item.appointment_status || "";
            const title = document.createElement("strong");
            title.textContent = "طلب مراجعة من: " + (item.patient_name || "مراجع");
            const date = document.createElement("p");
            date.textContent = baghdadAppointmentLabel(item.appointment_at, item.requested_date);
            const patient = document.createElement("p");
            patient.textContent =
                "العمر: " +
                    (item.patient_age ?? "غير محدد") +
                    " | المحافظة: " +
                    (item.patient_governorate || "غير محددة");
            const notes = document.createElement("p");
            notes.textContent = "ملاحظات: " + (item.appointment_notes || "لا توجد");
            const status = document.createElement("span");
            status.className = "tag";
            status.textContent = statusArabic(item.appointment_status);
            card.append(title, date, patient, notes, status);
            addBalsamMedicalRecordsButton(card, item.patient_id);
            if (item.rejection_reason) {
                const reason = document.createElement("p");
                reason.textContent = "سبب الرفض: " + item.rejection_reason;
                card.append(reason);
            }
            const actions = document.createElement("div");
            actions.className = "actions";
            if (item.appointment_status === "pending") {
                actions.appendChild(makeActionButton("تأكيد وتحديد الساعة", "", () => decideCenterDoctorAppointment({ ...item, id: item.appointment_id }, "confirm")));
                actions.appendChild(makeActionButton("رفض الطلب", "reject", () => decideCenterDoctorAppointment({ ...item, id: item.appointment_id }, "reject")));
            }
            else if (["approved", "confirmed"].includes(item.appointment_status)) {
                actions.appendChild(makeActionButton("تغيير الموعد", "secondary", () => decideCenterDoctorAppointment({ ...item, id: item.appointment_id }, "reschedule")));
                if (item.appointment_at && new Date(item.appointment_at) <= new Date())
                    actions.appendChild(makeActionButton("تسجيل الزيارة مكتملة", "", () => decideCenterDoctorAppointment({ ...item, id: item.appointment_id }, "complete")));
            }
            card.append(actions);
            list.append(card);
        });
    }
    catch (error) {
        showMessage("appointmentsStatus", "تعذر تحميل حجوزات المركز: " + portalErrorMessage(error));
    }
    finally {
        doctorState.appointmentsLoading = false;
    }
}
function openAppointmentDateTimePicker(initialDate, initialTime = "09:00") {
    return new Promise((resolve) => {
        const overlay = document.createElement("div");
        overlay.className = "appointment-picker-overlay";
        const today = baghdadDateOffset(0), tomorrow = baghdadDateOffset(1);
        overlay.innerHTML =
            '<form class="appointment-picker" role="dialog" aria-modal="true" aria-labelledby="appointmentPickerTitle"><div class="appointment-picker-head"><div class="appointment-picker-icon">◷</div><div><h3 id="appointmentPickerTitle">تحديد موعد المراجع</h3><p>اختر اليوم أو غداً ثم حدد ساعة الحضور</p></div></div><label for="appointmentPickerDay">يوم المراجعة</label><select id="appointmentPickerDay"><option value="' +
                today +
                '">اليوم</option><option value="' +
                tomorrow +
                '">غداً</option></select><label for="appointmentPickerTime">ساعة الحضور</label><input id="appointmentPickerTime" type="time" required><p class="appointment-picker-error" aria-live="polite"></p><div class="appointment-picker-actions"><button type="submit">تأكيد الموعد</button><button type="button" class="picker-cancel">إلغاء</button></div></form>';
        const form = overlay.querySelector("form"), dayInput = overlay.querySelector("#appointmentPickerDay"), timeInput = overlay.querySelector("#appointmentPickerTime"), error = overlay.querySelector(".appointment-picker-error");
        if (!form || !dayInput || !timeInput || !error)
            return resolve(null);
        if (initialDate === tomorrow)
            dayInput.value = tomorrow;
        timeInput.value = initialTime || "09:00";
        const futureTime = () => new Intl.DateTimeFormat("en-GB", {
            timeZone: "Asia/Baghdad",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
        }).format(new Date(Date.now() + 60000));
        const updateMinimum = () => {
            timeInput.min = dayInput.value === today ? futureTime() : "";
            if (dayInput.value === today &&
                (!timeInput.value || timeInput.value < timeInput.min))
                timeInput.value = timeInput.min;
        };
        dayInput.addEventListener("change", updateMinimum);
        updateMinimum();
        const close = (value) => {
            overlay.remove();
            resolve(value);
        };
        form.addEventListener("submit", (event) => {
            event.preventDefault();
            error.textContent = "";
            const date = dayInput.value, time = timeInput.value;
            if (!date || !time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
                error.textContent = "اختر اليوم أو غداً وساعة صحيحة.";
                return;
            }
            const localDate = new Date(date + "T" + time + ":00+03:00");
            if (Number.isNaN(localDate.getTime()) || localDate <= new Date()) {
                error.textContent = "اختر وقتاً مستقبلياً.";
                updateMinimum();
                return;
            }
            close({ date, time, iso: localDate.toISOString() });
        });
        form
            .querySelector(".picker-cancel")
            ?.addEventListener("click", () => close(null));
        overlay.addEventListener("click", (event) => {
            if (event.target === overlay)
                close(null);
        });
        document.body.append(overlay);
        dayInput.focus();
    });
}
async function decideCenterDoctorAppointment(item, action) {
    let at = null, reason = null;
    if (action === "confirm" || action === "reschedule") {
        const picked = await openAppointmentDateTimePicker(item.requested_date || "", item.appointment_at
            ? new Date(item.appointment_at).toLocaleTimeString("en-GB", {
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
            })
            : "09:00");
        if (!picked)
            return;
        at = picked.iso;
    }
    else if (action === "reject") {
        reason = prompt("اكتب سبب رفض الطلب:");
        if (!reason || !reason.trim()) {
            alert("سبب الرفض إلزامي.");
            return;
        }
    }
    const confirmation = action === "reject"
        ? "هل تريد رفض الطلب؟"
        : action === "complete"
            ? "هل تريد تسجيل الزيارة مكتملة؟"
            : "هل تريد حفظ الموعد المحدد؟";
    if (!confirm(confirmation))
        return;
    const { data, error } = await haderDecideBooking(db, "center", {
        p_appointment_id: item.id,
        p_action: action,
        p_appointment_at: at,
        p_rejection_reason: reason,
    });
    if (error || !data?.success) {
        alert("تعذر تنفيذ العملية: " + (error?.message || "لم يتم التأكيد"));
        return;
    }
    await loadAppointments();
}
function makeActionButton(label, className, callback) {
    const button = document.createElement("button");
    button.textContent = label;
    if (className)
        button.className = className;
    button.addEventListener("click", callback);
    return button;
}
async function updateAppointment(appointmentId, newStatus, requestedDate = "") {
    if (!doctorState.currentDoctorId)
        return;
    const action = newStatus === "approved"
        ? "confirm"
        : newStatus === "rejected"
            ? "reject"
            : newStatus === "completed"
                ? "complete"
                : newStatus;
    let appointmentAt = null, rejectionReason = null;
    if (action === "confirm" || action === "reschedule") {
        const picked = await openAppointmentDateTimePicker(requestedDate, "09:00");
        if (!picked)
            return;
        appointmentAt = picked.iso;
    }
    else if (action === "reject") {
        rejectionReason = prompt("سبب رفض الحجز:");
        if (!rejectionReason || !rejectionReason.trim()) {
            alert("سبب الرفض إلزامي.");
            return;
        }
    }
    if (!confirm("هل تريد تنفيذ الإجراء؟"))
        return;
    showMessage("appointmentsStatus", "جارٍ تحديث الحجز...");
    const { data, error } = await haderDecideBooking(db, "doctor", {
        p_appointment_id: appointmentId,
        p_action: action,
        p_appointment_at: appointmentAt,
        p_rejection_reason: rejectionReason,
    });
    if (error || !data?.success) {
        showMessage("appointmentsStatus", "تعذر تحديث الحجز: " + (error?.message || "لم يتم التأكيد"));
        return;
    }
    showMessage("appointmentsStatus", "تم تحديث الحجز بنجاح.");
    await loadAppointments();
}
