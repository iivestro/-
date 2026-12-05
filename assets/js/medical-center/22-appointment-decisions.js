"use strict";
function centerDayLabel(value) {
    return value === baghdadDateOffset(0)
        ? "اليوم"
        : value === baghdadDateOffset(1)
            ? "غداً"
            : "اليوم أو غداً";
}
async function openAppointmentDateTimePicker(initialDate, initialTime = "09:00") {
    return new Promise((resolve) => {
        const overlay = document.createElement("div");
        overlay.className = "appointment-picker-overlay";
        overlay.innerHTML =
            '<form class="appointment-picker" role="dialog" aria-modal="true" aria-labelledby="appointmentPickerTitle"><div class="appointment-picker-head"><div class="appointment-picker-icon">▦</div><div><h3 id="appointmentPickerTitle">تحديد موعد المراجع</h3><p>اختر اليوم أو غداً ثم حدد ساعة الحضور</p></div></div><label for="appointmentPickerDate">يوم المراجعة</label><select id="appointmentPickerDate" required><option value="' +
                baghdadDateOffset(0) +
                '">اليوم</option><option value="' +
                baghdadDateOffset(1) +
                '">غداً</option></select><label for="appointmentPickerTime">ساعة الحضور</label><input id="appointmentPickerTime" type="time" required><p class="appointment-picker-error" aria-live="polite"></p><div class="appointment-picker-actions"><button type="submit">تأكيد الموعد</button><button type="button" class="picker-cancel">إلغاء</button></div></form>';
        const form = overlay.querySelector("form"), dateInput = overlay.querySelector("#appointmentPickerDate"), timeInput = overlay.querySelector("#appointmentPickerTime"), error = overlay.querySelector(".appointment-picker-error");
        if (!form || !dateInput || !timeInput || !error)
            return resolve(null);
        const today = baghdadDateOffset(0), tomorrow = baghdadDateOffset(1);
        if (initialDate === tomorrow)
            dateInput.value = tomorrow;
        timeInput.value = initialTime || "09:00";
        const close = (value) => {
            overlay.remove();
            resolve(value);
        };
        form.addEventListener("submit", (event) => {
            event.preventDefault();
            error.textContent = "";
            const date = dateInput.value, time = timeInput.value;
            if (![today, tomorrow].includes(date) ||
                !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
                error.textContent = "اختر اليوم أو غداً وساعة صحيحة.";
                return;
            }
            const iso = new Date(date + "T" + time + ":00+03:00").toISOString();
            if (new Date(iso) <= new Date()) {
                error.textContent = "اختر ساعة مستقبلية.";
                return;
            }
            close({ date, time, iso });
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
async function decideCenterAppointment(item, action) {
    let appointmentAt = null, rejectionReason = null;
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
        appointmentAt = picked.iso;
    }
    else if (action === "reject") {
        rejectionReason = prompt("سبب رفض طلب الحجز:");
        if (!rejectionReason || !rejectionReason.trim()) {
            alert("سبب الرفض إلزامي.");
            return;
        }
    }
    const confirmation = action === "reject"
        ? "هل تريد رفض طلب الحجز؟"
        : action === "complete"
            ? "هل تريد تسجيل الزيارة مكتملة؟"
            : "هل تريد حفظ الموعد المحدد؟";
    if (!confirm(confirmation))
        return;
    const { data, error } = await haderDecideBooking(db, "center", {
        p_appointment_id: item.id,
        p_action: action,
        p_appointment_at: appointmentAt,
        p_rejection_reason: rejectionReason,
    });
    if (error || !data?.success) {
        showMessage("dashboardMessage", "تعذر تنفيذ العملية: " + (error?.message || "لم يتم التأكيد"), "error");
        return;
    }
    showMessage("dashboardMessage", "تم تحديث طلب الحجز بنجاح.", "success");
    await loadDashboard();
}
