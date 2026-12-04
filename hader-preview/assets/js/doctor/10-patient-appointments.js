"use strict";
function portalErrorMessage(reason) {
    return typeof reason === "object" && reason !== null && "message" in reason
        ? String(reason.message)
        : "";
}
"use strict";
let haderDoctorRequestVersion = 0;
async function loadAppointments() {
    if ((!currentDoctorId && !currentCenterDoctorId) || appointmentsLoading)
        return;
    const center = isCenterDoctor;
    const doctorId = currentCenterDoctorId || currentDoctorId;
    const version = ++haderDoctorRequestVersion;
    appointmentsLoading = true;
    const list = document.getElementById("appointmentsList");
    try {
        showMessage("appointmentsStatus", "جارٍ تحديث الحجوزات...");
        const { data, error } = await db.rpc(center
            ? "center_appointment_dashboard_data"
            : "independent_doctor_appointment_dashboard_data");
        if (version !== haderDoctorRequestVersion ||
            doctorId !== (currentCenterDoctorId || currentDoctorId))
            return;
        if (error)
            throw error;
        const rows = (data || []).filter((item) => !center || item.center_doctor_id === doctorId);
        updateStatistics(rows.map((x) => ({ status: x.appointment_status })));
        const mapped = rows.map((item) => ({
            id: item.appointment_id,
            patientId: item.patient_id,
            name: item.patient_name || "مراجع",
            dateLabel: baghdadAppointmentLabel(item.appointment_at, item.requested_date),
            patientLabel: "العمر: " +
                (item.patient_age ?? "غير محدد") +
                " | المحافظة: " +
                (item.patient_governorate || "غير محددة"),
            notes: item.appointment_notes || "لا توجد ملاحظات",
            status: item.appointment_status || "",
            statusLabel: statusArabic(item.appointment_status),
            rejectionReason: item.rejection_reason,
            canComplete: !!item.appointment_at && new Date(item.appointment_at) <= new Date(),
        }));
        if (typeof haderRenderAppointmentCards !== "function" ||
            typeof React === "undefined" ||
            typeof ReactDOM === "undefined")
            throw new Error("تعذر تحميل واجهة الحجوزات. أعد تحميل الصفحة.");
        haderRenderAppointmentCards(list, mapped, async (id, action) => {
            if (doctorId !== (currentCenterDoctorId || currentDoctorId))
                return;
            const item = rows.find((row) => row.appointment_id === id);
            if (!item)
                return;
            if (center)
                await decideCenterDoctorAppointment({ ...item, id }, action);
            else
                await updateAppointment(id, action === "confirm"
                    ? "approved"
                    : action === "reject"
                        ? "rejected"
                        : action === "complete"
                            ? "completed"
                            : action, item.requested_date, item.appointment_at);
        }, addBalsamMedicalRecordsButton);
        showMessage("appointmentsStatus", rows.length
            ? "عدد الحجوزات: " +
                rows.length +
                " | آخر تحديث: " +
                new Date().toLocaleTimeString("ar-IQ")
            : "لا توجد حجوزات حالياً.");
    }
    catch (error) {
        if (version !== haderDoctorRequestVersion)
            return;
        if (typeof haderClearAppointmentRoots === "function")
            haderClearAppointmentRoots(list);
        list.textContent = "";
        showMessage("appointmentsStatus", "تعذر تحميل الحجوزات: " + portalErrorMessage(error));
    }
    finally {
        if (version === haderDoctorRequestVersion)
            appointmentsLoading = false;
    }
}
async function loadCenterDoctorAppointments() {
    return loadAppointments();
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
                timeZone: "Asia/Baghdad",
                hour: "2-digit",
                minute: "2-digit",
                hourCycle: "h23",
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
async function updateAppointment(appointmentId, newStatus, requestedDate = "", existingAt = null) {
    if (!currentDoctorId)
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
        const picked = await openAppointmentDateTimePicker(requestedDate, existingAt
            ? new Date(existingAt).toLocaleTimeString("en-GB", {
                timeZone: "Asia/Baghdad",
                hour: "2-digit",
                minute: "2-digit",
                hourCycle: "h23",
            })
            : "09:00");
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
