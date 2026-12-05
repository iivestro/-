"use strict";
async function loadCenterDoctorScheduleEditor(doctor, box, status) {
    const { data, error } = await db
        .from("center_doctor_schedules")
        .select("id,day_of_week,start_time,end_time,is_available,unlimited_daily,max_daily_patients")
        .eq("center_doctor_id", doctor.id)
        .order("day_of_week");
    if (error) {
        status.textContent = "تعذر تحميل الدوام: " + error.message;
        return;
    }
    box.innerHTML = "";
    const names = [
        "الأحد",
        "الاثنين",
        "الثلاثاء",
        "الأربعاء",
        "الخميس",
        "الجمعة",
        "السبت",
    ];
    for (let day = 0; day < 7; day++) {
        const record = (data || []).find((x) => Number(x.day_of_week) === day);
        const row = document.createElement("div");
        row.className = "schedule-row";
        const title = document.createElement("strong");
        title.textContent = names[day] ?? "";
        const available = document.createElement("input");
        available.type = "checkbox";
        available.checked = record?.is_available === true;
        const start = document.createElement("input");
        start.type = "time";
        start.value = record?.start_time?.slice(0, 5) || "09:00";
        const end = document.createElement("input");
        end.type = "time";
        end.value = record?.end_time?.slice(0, 5) || "14:00";
        const unlimited = document.createElement("input");
        unlimited.type = "checkbox";
        unlimited.checked = record ? record.unlimited_daily !== false : true;
        const limit = document.createElement("input");
        limit.type = "number";
        limit.min = "1";
        limit.max = "500";
        limit.placeholder = "الحد اليومي";
        limit.value = record?.max_daily_patients ?? "";
        limit.disabled = unlimited.checked;
        unlimited.addEventListener("change", () => (limit.disabled = unlimited.checked));
        row.append(title, available, start, end, unlimited, limit);
        box.append(row);
        row.dataset.day = String(day);
        row.dataset.recordId = record?.id || "";
    }
    const save = document.createElement("button");
    save.type = "button";
    save.textContent = "حفظ دوام " + doctor.full_name;
    save.onclick = () => saveCenterDoctorSchedule(doctor.id, box, save);
    box.append(save);
}
async function saveCenterDoctorSchedule(doctorId, box, button) {
    button.disabled = true;
    try {
        for (const row of [...box.querySelectorAll(".schedule-row")]) {
            const [title, available, start, end, unlimited, limit] = row.children;
            if (!title ||
                !(available instanceof HTMLInputElement) ||
                !(start instanceof HTMLInputElement) ||
                !(end instanceof HTMLInputElement) ||
                !(unlimited instanceof HTMLInputElement) ||
                !(limit instanceof HTMLInputElement))
                throw new Error("تعذر قراءة حقول الدوام");
            const day = Number(row.dataset.day);
            if (available.checked &&
                (!start.value || !end.value || start.value >= end.value))
                throw new Error("تحقق من أوقات دوام اليوم " + title.textContent);
            const max = Number(limit.value);
            if (available.checked &&
                !unlimited.checked &&
                (!Number.isInteger(max) || max < 1 || max > 500))
                throw new Error("حدد الحد اليومي أو اختر غير محدد ليوم " + title.textContent);
            const { data: existing, error: findError } = await db
                .from("center_doctor_schedules")
                .select("id")
                .eq("center_doctor_id", doctorId)
                .eq("day_of_week", day)
                .limit(1)
                .maybeSingle();
            if (findError)
                throw findError;
            const values = {
                center_doctor_id: doctorId,
                day_of_week: day,
                start_time: start.value || "09:00",
                end_time: end.value || "14:00",
                is_available: available.checked,
                unlimited_daily: unlimited.checked,
                max_daily_patients: unlimited.checked ? null : max,
            };
            const result = existing
                ? await db
                    .from("center_doctor_schedules")
                    .update(values)
                    .eq("id", existing.id)
                : await db.from("center_doctor_schedules").insert(values);
            if (result.error)
                throw result.error;
        }
        showMessage("dashboardMessage", "تم حفظ جدول الدوام والحدود اليومية بنجاح.", "success");
    }
    catch (error) {
        showMessage("dashboardMessage", portalErrorMessage(error), "error");
    }
    finally {
        button.disabled = false;
    }
}
