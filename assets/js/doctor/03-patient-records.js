"use strict";
function medicalSection(panel, title) {
    const section = document.createElement("section");
    const heading = document.createElement("h4");
    heading.textContent = title;
    section.append(heading);
    panel.append(section);
    return section;
}
function medicalText(section, value) {
    const paragraph = document.createElement("p");
    paragraph.style.whiteSpace = "pre-wrap";
    paragraph.style.overflowWrap = "anywhere";
    paragraph.textContent = value;
    section.append(paragraph);
}
async function showPatientHistory(section, patientId) {
    const { data, error } = await db
        .from("patient_medical_history")
        .select("chronic_conditions,current_complaints")
        .eq("patient_id", patientId)
        .maybeSingle();
    if (error)
        throw error;
    const chronic = medicalSection(section, "الأمراض المزمنة");
    medicalText(chronic, data?.chronic_conditions?.trim() || "لم يدوّن المراجع أمراضاً مزمنة.");
    const complaints = medicalSection(section, "الأعراض والشكاوى الحالية");
    medicalText(complaints, data?.current_complaints?.trim() ||
        "لم يدوّن المراجع أعراضاً أو شكاوى حالية.");
}
async function showPatientReports(section, patientId) {
    const { data, error } = await db
        .from("patient_medical_records")
        .select("title,record_date,file_name,file_path")
        .eq("patient_id", patientId)
        .order("record_date", { ascending: false });
    if (error)
        throw error;
    if (!data?.length) {
        medicalText(section, "لم يرفق المراجع تقارير طبية.");
        return;
    }
    for (const record of data) {
        const row = document.createElement("p");
        const label = [record.title || record.file_name, record.record_date]
            .filter(Boolean)
            .join(" · ");
        const { data: signed, error: signError } = await db.storage
            .from("patient-medical-records")
            .createSignedUrl(record.file_path, 300);
        if (signError || !signed?.signedUrl) {
            row.textContent = label + " — تعذر فتح الملف";
        }
        else {
            const link = document.createElement("a");
            link.href = signed.signedUrl;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = label;
            row.append(link);
        }
        section.append(row);
    }
}
function addBalsamMedicalRecordsButton(card, patientId) {
    if (!patientId)
        return;
    const button = makeActionButton("عرض سجل المراجع", "secondary", () => {
        const existing = card.querySelector(".patient-records-panel");
        if (existing) {
            existing.remove();
            button.textContent = "عرض سجل المراجع";
            button.setAttribute("aria-expanded", "false");
            return;
        }
        const panel = document.createElement("div");
        panel.className = "status patient-records-panel";
        card.append(panel);
        button.textContent = "إخفاء سجل المراجع";
        button.setAttribute("aria-expanded", "true");
        const history = medicalSection(panel, "التاريخ الطبي");
        const reports = medicalSection(panel, "التقارير المرفقة");
        showPatientHistory(history, patientId).catch(() => medicalText(history, "تعذر تحميل التاريخ الطبي. أعد فتح السجل للمحاولة مجدداً."));
        showPatientReports(reports, patientId).catch(() => medicalText(reports, "تعذر تحميل التقارير. أعد فتح السجل للمحاولة مجدداً."));
    });
    button.setAttribute("aria-expanded", "false");
    card.append(button);
}
