"use strict";
function statusArabic(status) {
    const labels = {
        pending: "قيد الانتظار",
        approved: "مقبول",
        confirmed: "مؤكد",
        rejected: "مرفوض",
        cancelled: "ملغي",
        completed: "مكتمل",
    };
    return labels[status] || status || "غير محدد";
}
function updateStatistics(data) {
    const completed = (data || []).filter((item) => item.status === "completed");
    document.getElementById("completedVisits").textContent =
        completed.length.toLocaleString("en-US");
    const revenue = document.getElementById("totalRevenue");
    if (doctorState.doctorFee === null || doctorState.doctorFee === undefined || doctorState.doctorFee === "")
        revenue.textContent = "غير محدد";
    else
        revenue.textContent =
            (completed.length * Number(doctorState.doctorFee)).toLocaleString("en-US") + " د.ع";
}
