"use strict";
function setPatientDayOptions(select) {
    select.replaceChildren(new Option("اليوم", baghdadDateOffset(0)), new Option("غداً", baghdadDateOffset(1)));
}
function patientAppointmentDayTime(appointmentAt, requestedDate) {
    return haderAppointmentDayTime(appointmentAt, requestedDate, "موعدك: ");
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
