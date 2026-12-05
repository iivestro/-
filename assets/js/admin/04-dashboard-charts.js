"use strict";
function dateKey(value) {
    const d = new Date(value);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function last30Days() {
    const days = [], today = new Date();
    today.setHours(0, 0, 0, 0);
    for (let i = 29; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        days.push(dateKey(d));
    }
    return days;
}
function buildSeries(rows, days) {
    const counts = {};
    days.forEach((d) => (counts[d] = 0));
    (rows || []).forEach((row) => {
        if (!row.created_at)
            return;
        const key = dateKey(row.created_at);
        if (Object.prototype.hasOwnProperty.call(counts, key))
            counts[key] = (counts[key] ?? 0) + 1;
    });
    return days.map((d) => counts[d] ?? 0);
}
function drawLineChart(canvasId, labels, values) {
    const canvas = document.getElementById(canvasId);
    if (!(canvas instanceof HTMLCanvasElement))
        return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width)
        return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = rect.width * ratio;
    canvas.height = rect.height * ratio;
    const ctx = canvas.getContext("2d");
    if (!ctx)
        return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const w = rect.width, h = rect.height;
    const pad = { top: 20, right: 38, bottom: 38, left: 38 };
    const cw = w - pad.left - pad.right, ch = h - pad.top - pad.bottom;
    const max = Math.max(4, ...values), step = Math.ceil(max / 4), top = step * 4;
    ctx.clearRect(0, 0, w, h);
    ctx.font = "11px Arial";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.strokeStyle = "#cceeff";
    ctx.fillStyle = "#668397";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
        const y = pad.top + ch - (i / 4) * ch;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(w - pad.right, y);
        ctx.stroke();
        ctx.fillText(String(i * step), pad.left - 8, y);
    }
    const xAt = (i) => pad.left + (i / Math.max(1, values.length - 1)) * cw;
    const yAt = (v) => pad.top + ch - (v / top) * ch;
    ctx.strokeStyle = "#0284c7";
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    values.forEach((v, i) => {
        const x = xAt(i), y = yAt(v);
        if (i === 0)
            ctx.moveTo(x, y);
        else
            ctx.lineTo(x, y);
    });
    ctx.stroke();
    values.forEach((v, i) => {
        ctx.beginPath();
        ctx.arc(xAt(i), yAt(v), 3.2, 0, Math.PI * 2);
        ctx.fillStyle = "#38bdf8";
        ctx.fill();
    });
    ctx.fillStyle = "#668397";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    [0, 7, 14, 21, 29].forEach((i) => ctx.fillText(labels[i]?.slice(5) ?? "", xAt(i), h - pad.bottom + 12));
}
function renderCharts() {
    const days = last30Days();
    drawLineChart("patientsChart", days, buildSeries(adminState.chartData.patients, days));
    drawLineChart("appointmentsChart", days, buildSeries(adminState.chartData.appointments, days));
    drawLineChart("doctorsChart", days, buildSeries(adminState.chartData.doctors, days));
}
