"use strict";
function normalizeCenterSearch(value) {
    return String(value || "")
        .toLocaleLowerCase("ar")
        .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
        .replace(/[أإآ]/g, "ا")
        .replace(/ى/g, "ي")
        .replace(/ة/g, "ه")
        .replace(/\s+/g, " ")
        .trim();
}
function filterMedicalCenters() {
    const query = normalizeCenterSearch(el("centerSearch")?.value || "");
    const filtered = patientState.medicalCentersCache.filter((center) => {
        const searchable = [center.name, center.address, center.city, center.phone]
            .map(normalizeCenterSearch)
            .join(" ");
        return !query || searchable.includes(query);
    });
    renderMedicalCenters(filtered);
}
function renderMedicalCenters(centers) {
    const list = el("centerList"), empty = el("centerSearchEmpty"), info = el("centerSearchInfo");
    list.innerHTML = "";
    if (info)
        info.textContent = patientState.medicalCentersCache.length
            ? "عدد المراكز المطابقة: " +
                centers.length +
                " من " +
                patientState.medicalCentersCache.length
            : "";
    if (!centers.length) {
        list.classList.add("hidden");
        empty?.classList.remove("hidden");
        return;
    }
    list.classList.remove("hidden");
    empty?.classList.add("hidden");
    centers.forEach((center) => {
        const card = document.createElement("article");
        card.className = "center-card";
        const cover = document.createElement("div");
        cover.className = "center-cover";
        if (center.image_url) {
            const image = document.createElement("img");
            image.src = center.image_url;
            image.alt = "صورة " + (center.name || "المركز الطبي");
            image.loading = "lazy";
            image.onerror = () => {
                image.remove();
                cover.classList.add("center-cover-fallback");
                cover.textContent = "✚";
            };
            cover.append(image);
        }
        else {
            cover.classList.add("center-cover-fallback");
            cover.textContent = "✚";
        }
        const content = document.createElement("div");
        content.className = "center-content";
        const heading = document.createElement("div");
        heading.className = "center-heading";
        const title = document.createElement("h3");
        title.textContent = center.name || "مركز طبي";
        const kind = document.createElement("span");
        kind.className = "provider-kind";
        kind.textContent = "مركز طبي";
        heading.append(title, kind);
        const meta = document.createElement("div");
        meta.className = "center-meta";
        const addMeta = (icon, label, value) => {
            const row = document.createElement("div");
            row.className = "center-meta-row";
            const mark = document.createElement("span");
            mark.textContent = icon;
            const text = document.createElement("span");
            const strong = document.createElement("b");
            strong.textContent = label + " ";
            text.append(strong, document.createTextNode(value || "غير محدد"));
            row.append(mark, text);
            meta.append(row);
        };
        addMeta("⌖", "العنوان:", center.address || center.city);
        addMeta("☎", "الهاتف:", center.phone);
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "استعراض أطباء المركز ←";
        button.onclick = () => openCenterDoctors(center.id, center.name || "المركز الطبي");
        content.append(heading, meta, button);
        card.append(cover, content);
        list.appendChild(card);
    });
}
async function loadMedicalCenters() {
    const list = el("centerList");
    list.classList.remove("hidden");
    list.textContent = "جاري تحميل المراكز الطبية...";
    if (el("centerSearch"))
        el("centerSearch").value = "";
    if (el("centerSearchEmpty"))
        el("centerSearchEmpty").classList.add("hidden");
    if (el("centerSearchInfo"))
        el("centerSearchInfo").textContent = "";
    const { data: centers, error } = await db
        .from("medical_centers")
        .select("id,name,address,phone,city,maps_url,image_url")
        .eq("is_active", true)
        .order("name", { ascending: true });
    if (error) {
        patientState.medicalCentersCache = [];
        list.textContent = "تعذر تحميل المراكز الطبية: " + error.message;
        return;
    }
    patientState.medicalCentersCache = centers || [];
    if (!patientState.medicalCentersCache.length) {
        list.textContent = "لا توجد مراكز طبية متاحة حالياً.";
        return;
    }
    filterMedicalCenters();
}
async function openCenterDoctors(centerId, centerName) {
    el("patientDoctorOfferLabel").textContent = "عروض المراكز الطبية";
    patientState.currentCenterId = centerId;
    patientState.previousView = "centers";
    el("centers").classList.add("hidden");
    el("doctors").classList.remove("hidden");
    el("doctorsTitle").textContent = "أطباء " + centerName;
    el("doctorsIntro").textContent =
        "هذه قائمة الأطباء المرتبطين بهذا المركز. الحجز يتم مع الطبيب الذي تختاره.";
    el("nearestDoctorToolbar").classList.add("hidden");
    el("doctorSearch").value = "";
    await loadDoctors(centerId);
    window.scrollTo({ top: 0, behavior: "smooth" });
}
