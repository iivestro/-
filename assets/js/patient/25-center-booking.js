"use strict";
async function selectCenterDoctor(doctor) {
    patientState.selectedCenterDoctor = doctor;
    patientState.selectedDoctor = null;
    patientState.selectedSchedules = [];
    const old = el("booking");
    if (old)
        old.remove();
    const panel = document.createElement("div");
    panel.id = "booking";
    const heading = document.createElement("h3");
    heading.textContent = "طلب موعد مع " + (doctor.full_name || "الطبيب");
    const msg = document.createElement("p");
    msg.id = "scheduleMessage";
    msg.className = "muted";
    msg.textContent = "جاري تحميل أيام الدوام...";
    const label = document.createElement("label");
    label.textContent = "يوم المراجعة (اليوم أو غداً)";
    const date = document.createElement("select");
    date.id = "appointmentDate";
    setPatientDayOptions(date);
    const notesLabel = document.createElement("label");
    notesLabel.textContent = "ملاحظات (اختياري)";
    const notes = document.createElement("textarea");
    notes.id = "appointmentNotes";
    notes.rows = 3;
    const button = document.createElement("button");
    button.id = "bookButton";
    button.textContent = "إرسال طلب الحجز";
    const result = document.createElement("p");
    result.id = "bookingMessage";
    result.className = "msg";
    panel.append(heading, msg, label, date, notesLabel, notes, button, result);
    el("doctorList").prepend(panel);
    const { data, error } = await haderReadDoctorSchedules(db, "center", doctor.id);
    if (error) {
        msg.textContent = "تعذر تحميل الدوام: " + error.message;
        button.disabled = true;
        return;
    }
    patientState.selectedSchedules = data || [];
    if (!patientState.selectedSchedules.some((s) => Number(s.day_of_week) === new Date(date.value + "T12:00:00").getDay()) &&
        patientState.selectedSchedules.some((s) => Number(s.day_of_week) ===
            new Date(baghdadDateOffset(1) + "T12:00:00").getDay()))
        date.value = baghdadDateOffset(1);
    if (!patientState.selectedSchedules.length) {
        msg.textContent = "لم يحدد الطبيب أيام دوام متاحة حالياً.";
        button.disabled = true;
        return;
    }
    date.addEventListener("change", checkCenterSelectedDay);
    button.addEventListener("click", bookCenterAppointment);
    checkCenterSelectedDay();
}
function checkCenterSelectedDay() {
    const date = el("appointmentDate")?.value;
    if (!date)
        return;
    const day = new Date(date + "T12:00:00").getDay();
    const schedule = patientState.selectedSchedules.find((s) => Number(s.day_of_week) === day);
    if (!schedule) {
        el("scheduleMessage").textContent = "لا يوجد دوام متاح في هذا اليوم.";
        el("bookButton").disabled = true;
        return;
    }
    const cap = schedule.unlimited_daily
        ? "العدد اليومي غير محدد"
        : "الحد اليومي: " + schedule.max_daily_patients + " مراجع";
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
async function bookCenterAppointment() {
    if (!patientState.selectedCenterDoctor)
        return;
    const date = el("appointmentDate").value, notes = el("appointmentNotes").value.trim();
    if (!date) {
        el("bookingMessage").textContent = "اختر يوم المراجعة.";
        return;
    }
    const day = new Date(date + "T12:00:00").getDay();
    if (!patientState.selectedSchedules.some((s) => Number(s.day_of_week) === day)) {
        el("bookingMessage").textContent = "لا يوجد دوام في اليوم المحدد.";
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
    const { error } = await haderCreateBooking(db, "center", user.id, patientState.selectedCenterDoctor.id, patientState.selectedCenterDoctor.center_id, date, notes);
    button.disabled = false;
    if (error) {
        el("bookingMessage").textContent = "تعذر إرسال الطلب: " + error.message;
        return;
    }
    el("bookingMessage").textContent =
        "تم إرسال طلبك. سيحدد الطبيب أو المركز ساعة الحضور عند الموافقة.";
    await loadMyAppointments();
}
