"use strict";
function checkSelectedDay() {
    const date = el("appointmentDate").value;
    if (!date)
        return;
    const day = new Date(date + "T12:00:00").getDay();
    const schedule = patientState.selectedSchedules.find((s) => Number(s.day_of_week) === day && s.is_available === true);
    if (!schedule) {
        if (patientState.selectedSchedules.length === 0) {
            el("scheduleMessage").textContent =
                "لم يحدد الطبيب ساعات دوام منشورة بعد. يمكنك إرسال طلب، وسيحدد الطبيب موعد الحضور عند الموافقة.";
            el("bookButton").disabled = false;
        }
        else {
            el("scheduleMessage").textContent =
                "لا يوجد دوام متاح للطبيب في هذا اليوم.";
            el("bookButton").disabled = true;
        }
        return;
    }
    const cap = schedule.unlimited_daily === false
        ? "الحد اليومي: " + schedule.max_daily_patients + " مراجع"
        : "العدد اليومي غير محدد";
    el("scheduleMessage").textContent =
        "دوام الطبيب من " +
            schedule.start_time.slice(0, 5) +
            " إلى " +
            schedule.end_time.slice(0, 5) +
            " — " +
            cap +
            ". سيحدد الطبيب ساعة الحضور عند الموافقة.";
    el("bookButton").disabled = false;
}
async function bookAppointment() {
    if (!patientState.selectedDoctor)
        return;
    const date = el("appointmentDate").value;
    const notes = el("appointmentNotes").value.trim();
    if (!date) {
        el("bookingMessage").textContent = "اختر يوم المراجعة.";
        return;
    }
    const day = new Date(date + "T12:00:00").getDay();
    if (patientState.selectedSchedules.length &&
        !patientState.selectedSchedules.some((s) => Number(s.day_of_week) === day && s.is_available === true)) {
        el("bookingMessage").textContent = "لا يوجد دوام للطبيب في هذا اليوم.";
        return;
    }
    const { data: { user }, error: authError, } = await db.auth.getUser();
    if (authError || !user) {
        el("bookingMessage").textContent = "انتهت جلسة الدخول. سجل الدخول مجدداً.";
        return;
    }
    const button = el("bookButton");
    button.disabled = true;
    el("bookingMessage").textContent = "جارٍ إرسال طلب الحجز...";
    const { data, error } = await haderCreateBooking(db, "doctor", user.id, patientState.selectedDoctor.id, null, date, notes);
    button.disabled = false;
    if (error || !data?.success) {
        el("bookingMessage").textContent =
            "تعذر إرسال طلب الحجز: " +
                (error?.message || "تعذر التحقق من السعة اليومية");
        return;
    }
    el("bookingMessage").textContent =
        "تم إرسال طلبك. سيحدد الطبيب ساعة الحضور عند الموافقة.";
    await loadMyAppointments();
}
