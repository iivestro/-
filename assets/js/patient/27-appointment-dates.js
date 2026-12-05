"use strict";
function baghdadDateOffset(offset = 0) {
    const p = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Baghdad",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    })
        .formatToParts(new Date())
        .reduce((o, x) => ((o[x.type] = x.value), o), {});
    const d = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + offset));
    return (d.getUTCFullYear() +
        "-" +
        String(d.getUTCMonth() + 1).padStart(2, "0") +
        "-" +
        String(d.getUTCDate()).padStart(2, "0"));
}
function setPatientDayOptions(select) {
    select.replaceChildren(new Option("اليوم", baghdadDateOffset(0)), new Option("غداً", baghdadDateOffset(1)));
}
function baghdadDayLabel(value) {
    const date = String(value || "").slice(0, 10);
    return date === baghdadDateOffset(0)
        ? "اليوم"
        : date === baghdadDateOffset(1)
            ? "غداً"
            : date || "غير محدد";
}
function patientAppointmentDayTime(appointmentAt, requestedDate) {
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
    return ("موعدك: " +
        baghdadDayLabel(day) +
        "، الساعة " +
        new Date(appointmentAt).toLocaleTimeString("ar-IQ", {
            timeZone: "Asia/Baghdad",
            hour: "2-digit",
            minute: "2-digit",
        }));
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
