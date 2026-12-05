"use strict";
function normalizeSearch(value) {
    return String(value || "")
        .toLocaleLowerCase("ar")
        .normalize("NFD")
        .replace(/[\u064B-\u065F\u0670]/g, "")
        .replace(/ـ/g, "")
        .trim();
}
function clinicCoordinates(clinic) {
    if (!clinic || clinic.latitude == null || clinic.longitude == null)
        return null;
    const latitude = Number(clinic.latitude), longitude = Number(clinic.longitude);
    if (!Number.isFinite(latitude) ||
        latitude < -90 ||
        latitude > 90 ||
        !Number.isFinite(longitude) ||
        longitude < -180 ||
        longitude > 180)
        return null;
    return { latitude, longitude };
}
function distanceBetweenKm(first, second) {
    const radians = (value) => (value * Math.PI) / 180;
    const deltaLatitude = radians(second.latitude - first.latitude), deltaLongitude = radians(second.longitude - first.longitude);
    const a = Math.sin(deltaLatitude / 2) ** 2 +
        Math.cos(radians(first.latitude)) *
            Math.cos(radians(second.latitude)) *
            Math.sin(deltaLongitude / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function formatDistance(kilometers) {
    return kilometers < 1
        ? Math.max(1, Math.round(kilometers * 1000)) + " م"
        : kilometers.toFixed(1) + " كم";
}
function findNearestDoctor() {
    const button = el("nearestDoctorButton"), status = el("nearestDoctorStatus");
    if (!navigator.geolocation) {
        status.textContent = "المتصفح لا يدعم تحديد الموقع.";
        return;
    }
    button.disabled = true;
    status.textContent = "جارٍ تحديد موقعك...";
    navigator.geolocation.getCurrentPosition(async (position) => {
        patientState.patientLocation = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
        };
        el("doctorsTitle").textContent = "الأطباء الأقرب إليك";
        status.textContent = "تم تحديد موقعك. جارٍ ترتيب الأطباء...";
        try {
            await loadDoctors();
        }
        finally {
            button.disabled = false;
        }
    }, (error) => {
        button.disabled = false;
        status.textContent =
            error.code === 1
                ? "اسمح للمتصفح باستخدام موقعك ثم أعد المحاولة."
                : error.code === 3
                    ? "انتهت مهلة تحديد الموقع؛ حاول مرة أخرى."
                    : "تعذر تحديد موقعك حالياً.";
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
}
function filterDoctors() {
    const query = normalizeSearch(el("doctorSearch").value);
    const cards = [
        ...el("doctorList").querySelectorAll(".doctor[data-name]"),
    ];
    let visible = 0;
    cards.forEach((card) => {
        const match = !query ||
            (card.dataset.name ?? "").includes(query) ||
            (card.dataset.specialty ?? "").includes(query);
        card.classList.toggle("hidden", !match);
        if (match)
            visible++;
    });
    el("doctorSearchEmpty").classList.toggle("hidden", !query || visible > 0);
}
