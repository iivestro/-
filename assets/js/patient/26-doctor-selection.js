"use strict";
async function selectDoctor(doctor, name) {
    patientState.selectedCenterDoctor = null;
    patientState.selectedDoctor = doctor;
    patientState.selectedSchedules = [];
    const old = el("booking");
    if (old)
        old.remove();
    const panel = document.createElement("div");
    panel.id = "booking";
    const heading = document.createElement("h3");
    heading.textContent = "حجز موعد مع الطبيب: " + name;
    const scheduleMessage = document.createElement("p");
    scheduleMessage.id = "scheduleMessage";
    scheduleMessage.className = "muted";
    scheduleMessage.textContent = "جاري تحميل دوام الطبيب...";
    const dateLabel = document.createElement("label");
    dateLabel.textContent = "يوم المراجعة (اليوم أو غداً)";
    const dateInput = document.createElement("select");
    dateInput.id = "appointmentDate";
    setPatientDayOptions(dateInput);
    const notesLabel = document.createElement("label");
    notesLabel.textContent = "ملاحظات (اختياري)";
    const notes = document.createElement("textarea");
    notes.id = "appointmentNotes";
    notes.rows = 3;
    notes.placeholder = "اكتب ملاحظاتك هنا";
    const book = document.createElement("button");
    book.id = "bookButton";
    book.textContent = "إرسال طلب الحجز";
    const result = document.createElement("p");
    result.id = "bookingMessage";
    result.className = "msg";
    panel.append(heading, scheduleMessage, dateLabel, dateInput, notesLabel, notes, book, result);
    el("doctorList").prepend(panel);
    dateInput.addEventListener("change", checkSelectedDay);
    book.addEventListener("click", bookAppointment);
    const { data, error } = await haderReadDoctorSchedules(db, "doctor", doctor.id);
    if (error) {
        scheduleMessage.textContent = "تعذر تحميل الدوام: " + error.message;
        book.disabled = true;
        return;
    }
    patientState.selectedSchedules = data || [];
    const activeSchedules = patientState.selectedSchedules.filter((s) => s.is_available === true);
    if (!activeSchedules.some((s) => Number(s.day_of_week) ===
        new Date(dateInput.value + "T12:00:00").getDay()) &&
        activeSchedules.some((s) => Number(s.day_of_week) ===
            new Date(baghdadDateOffset(1) + "T12:00:00").getDay()))
        dateInput.value = baghdadDateOffset(1);
    if (!patientState.selectedSchedules.length) {
        scheduleMessage.textContent =
            "لم يحدد الطبيب ساعات دوام منشورة بعد. يمكنك إرسال طلب، وسيحدد الطبيب موعد الحضور عند الموافقة.";
        book.disabled = false;
        return;
    }
    checkSelectedDay();
}
