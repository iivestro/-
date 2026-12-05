"use strict";
function baghdadDateOffset(offset = 0, now = new Date()) {
    const p = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Baghdad",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    })
        .formatToParts(now)
        .reduce((o, x) => ((o[x.type] = x.value), o), {});
    const d = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + offset));
    return (d.getUTCFullYear() +
        "-" +
        String(d.getUTCMonth() + 1).padStart(2, "0") +
        "-" +
        String(d.getUTCDate()).padStart(2, "0"));
}
function baghdadDayLabel(value) {
    const date = String(value || "").slice(0, 10);
    return date === baghdadDateOffset(0)
        ? "اليوم"
        : date === baghdadDateOffset(1)
            ? "غداً"
            : date || "غير محدد";
}
function haderAppointmentDayTime(appointmentAt, requestedDate, prefix) {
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
    return (prefix +
        baghdadDayLabel(day) +
        "، الساعة " +
        new Date(appointmentAt).toLocaleTimeString("ar-IQ", {
            timeZone: "Asia/Baghdad",
            hour: "2-digit",
            minute: "2-digit",
        }));
}
