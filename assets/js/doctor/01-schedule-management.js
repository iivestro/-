"use strict";
function renderSchedule(records) {
    const container = document.getElementById("scheduleList");
    container.innerHTML = "";
    days.forEach((day) => {
        const record = records.find((item) => Number(item.day_of_week) === day.number);
        const row = document.createElement("div");
        row.className = "day";
        const title = document.createElement("strong");
        title.textContent = day.name;
        const label = document.createElement("label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.id = "available_" + day.number;
        checkbox.checked = record ? record.is_available : false;
        label.appendChild(checkbox);
        label.append(" متاح");
        const start = document.createElement("input");
        start.type = "time";
        start.id = "start_" + day.number;
        start.value = record?.start_time ? record.start_time.slice(0, 5) : "09:00";
        const end = document.createElement("input");
        end.type = "time";
        end.id = "end_" + day.number;
        end.value = record?.end_time ? record.end_time.slice(0, 5) : "14:00";
        row.append(title, label, start, end);
        {
            const unlimitedLabel = document.createElement("label");
            const unlimited = document.createElement("input");
            unlimited.type = "checkbox";
            unlimited.id = "unlimited_" + day.number;
            unlimited.checked = record ? record.unlimited_daily !== false : true;
            unlimitedLabel.append(unlimited, document.createTextNode(" غير محدد"));
            const max = document.createElement("input");
            max.type = "number";
            max.min = "1";
            max.max = "500";
            max.id = "max_" + day.number;
            max.placeholder = "الحد اليومي";
            max.value = String(record?.max_daily_patients ?? "");
            max.disabled = unlimited.checked;
            unlimited.addEventListener("change", () => {
                max.disabled = unlimited.checked;
            });
            row.append(unlimitedLabel, max);
        }
        container.appendChild(row);
    });
}
async function loadSchedule() {
    if (!doctorState.currentDoctorId && !doctorState.currentCenterDoctorId)
        return;
    showMessage("scheduleStatus", "جارٍ تحميل الدوام...");
    const { data, error } = doctorState.isCenterDoctor
        ? await db
            .from("center_doctor_schedules")
            .select("id,center_doctor_id,day_of_week,start_time,end_time,is_available,unlimited_daily,max_daily_patients")
            .eq("center_doctor_id", doctorState.currentCenterDoctorId)
        : await db
            .from("doctor_schedules")
            .select("id,doctor_id,day_of_week,start_time,end_time,is_available,unlimited_daily,max_daily_patients")
            .eq("doctor_id", doctorState.currentDoctorId);
    if (error) {
        showMessage("scheduleStatus", "تعذر تحميل الدوام: " + error.message);
        return;
    }
    renderSchedule(data || []);
    showMessage("scheduleStatus", "تم تحميل الدوام الأسبوعي.");
}
async function saveSchedule() {
    if (!doctorState.currentDoctorId && !doctorState.currentCenterDoctorId)
        return;
    const button = document.getElementById("saveScheduleButton");
    button.disabled = true;
    showMessage("scheduleStatus", "جارٍ حفظ الدوام...");
    try {
        for (const day of days) {
            const available = scheduleInput("available_" + day.number).checked;
            const start = scheduleInput("start_" + day.number).value;
            const end = scheduleInput("end_" + day.number).value;
            if (available && (!start || !end || start >= end)) {
                showMessage("scheduleStatus", "تحقق من وقت بداية ونهاية دوام يوم " + day.name);
                return;
            }
            if (doctorState.isCenterDoctor) {
                const unlimited = scheduleInput("unlimited_" + day.number).checked;
                const maxText = scheduleInput("max_" + day.number).value;
                const max = Number(maxText);
                if (available &&
                    !unlimited &&
                    (!Number.isInteger(max) || max < 1 || max > 500))
                    throw new Error("حدد حداً يومياً صحيحاً ليوم " + day.name + " أو اختر غير محدد.");
                const { data: existing, error: findError } = await db
                    .from("center_doctor_schedules")
                    .select("id")
                    .eq("center_doctor_id", doctorState.currentCenterDoctorId)
                    .eq("day_of_week", day.number)
                    .limit(1)
                    .maybeSingle();
                if (findError)
                    throw findError;
                const values = {
                    center_doctor_id: doctorState.currentCenterDoctorId,
                    day_of_week: day.number,
                    start_time: start || "09:00",
                    end_time: end || "14:00",
                    is_available: available,
                    unlimited_daily: unlimited,
                    max_daily_patients: unlimited ? null : max,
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
            else {
                const { data: existing, error: findError } = await db
                    .from("doctor_schedules")
                    .select("id")
                    .eq("doctor_id", doctorState.currentDoctorId)
                    .eq("day_of_week", day.number)
                    .limit(1)
                    .maybeSingle();
                if (findError)
                    throw findError;
                const unlimited = scheduleInput("unlimited_" + day.number).checked;
                const maxText = scheduleInput("max_" + day.number).value;
                const max = Number(maxText);
                if (available &&
                    !unlimited &&
                    (!Number.isInteger(max) || max < 1 || max > 500))
                    throw new Error("حدد حداً يومياً صحيحاً ليوم " + day.name + " أو اختر غير محدد.");
                const values = {
                    doctor_id: doctorState.currentDoctorId,
                    day_of_week: day.number,
                    start_time: start || "09:00",
                    end_time: end || "14:00",
                    is_available: available,
                    unlimited_daily: unlimited,
                    max_daily_patients: unlimited ? null : max,
                };
                const result = existing
                    ? await db
                        .from("doctor_schedules")
                        .update(values)
                        .eq("id", existing.id)
                    : await db.from("doctor_schedules").insert(values);
                if (result.error)
                    throw result.error;
            }
        }
        showMessage("scheduleStatus", "تم حفظ الدوام الأسبوعي بنجاح.");
        await loadSchedule();
    }
    catch (error) {
        showMessage("scheduleStatus", "تعذر حفظ الدوام: " + portalErrorMessage(error));
    }
    finally {
        button.disabled = false;
    }
}
