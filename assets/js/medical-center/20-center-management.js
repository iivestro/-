"use strict";
function renderCenterManagement(doctors, appointments, patients) {
    const container = $("doctorsContainer");
    const pending = appointments.filter((a) => a.status === "pending").length;
    const confirmed = appointments.filter((a) => ["approved", "confirmed"].includes(a.status)).length;
    $("doctorsCount").textContent = String(doctors.length);
    $("appointmentsCount").textContent = String(appointments.length);
    $("pendingCount").textContent = String(pending);
    $("approvedCount").textContent = String(confirmed);
    container.innerHTML = "";
    if (!doctors.length) {
        container.textContent = "لا يوجد أطباء مسجلون في هذا المركز حالياً.";
        return;
    }
    const dayNames = [
        "الأحد",
        "الاثنين",
        "الثلاثاء",
        "الأربعاء",
        "الخميس",
        "الجمعة",
        "السبت",
    ];
    doctors.forEach((doctor) => {
        const card = document.createElement("section");
        card.className = "doctor-card";
        const heading = document.createElement("h3");
        heading.textContent = "د. " + doctor.full_name;
        const details = document.createElement("p");
        details.textContent =
            "الاختصاص: " +
                (doctor.specialty || "غير محدد") +
                " | المؤهل: " +
                (doctor.qualification || "غير محدد") +
                " | الخبرة: " +
                (doctor.experience_years ?? "غير محددة") +
                " | أجرة الكشف: " +
                (doctor.consultation_fee ?? "غير محددة") +
                " د.ع | الحالة: " +
                (doctor.is_active ? "فعال" : "موقوف");
        card.append(heading, details);
        const scheduleTitle = document.createElement("h4");
        scheduleTitle.textContent = "دوام الطبيب والحد اليومي";
        card.append(scheduleTitle);
        const scheduleBox = document.createElement("div");
        scheduleBox.className = "appointment-info";
        const scheduleStatus = document.createElement("p");
        scheduleStatus.className = "muted";
        scheduleStatus.textContent = "جارٍ تحميل الدوام...";
        scheduleBox.append(scheduleStatus);
        card.append(scheduleBox);
        const appointmentTitle = document.createElement("h4");
        appointmentTitle.textContent = "طلبات وحجوزات المراجعين";
        card.append(appointmentTitle);
        const rows = appointments.filter((a) => a.center_doctor_id === doctor.id);
        if (!rows.length) {
            const empty = document.createElement("p");
            empty.textContent = "لا توجد حجوزات لهذا الطبيب.";
            card.append(empty);
        }
        rows.forEach((a) => {
            const patient = a;
            const box = document.createElement("div");
            box.className = "appointment";
            const who = document.createElement("strong");
            who.textContent = "المراجع: " + (patient.patient_name || "غير معروف");
            const when = document.createElement("p");
            const requestedDay = a.appointment_at
                ? new Intl.DateTimeFormat("en-CA", {
                    timeZone: "Asia/Baghdad",
                    year: "numeric",
                    month: "2-digit",
                    day: "2-digit",
                }).format(new Date(a.appointment_at))
                : a.requested_date;
            when.textContent = a.appointment_at
                ? "موعد المراجع: " +
                    centerDayLabel(requestedDay) +
                    "، الساعة " +
                    new Date(a.appointment_at).toLocaleTimeString("ar-IQ", {
                        timeZone: "Asia/Baghdad",
                        hour: "2-digit",
                        minute: "2-digit",
                    })
                : "اليوم المطلوب: " +
                    centerDayLabel(a.requested_date) +
                    " — بانتظار تحديد الساعة";
            const status = document.createElement("p");
            status.textContent =
                "الحالة: " +
                    ({
                        pending: "قيد الانتظار",
                        approved: "مقبول سابقاً",
                        confirmed: "مؤكد",
                        completed: "مكتمل",
                        rejected: "مرفوض",
                        cancelled: "ملغي",
                    }[a.status] || a.status);
            const notes = document.createElement("p");
            notes.textContent = "ملاحظات: " + (a.notes || "لا توجد");
            box.append(who, when, status, notes);
            if (a.rejection_reason) {
                const reason = document.createElement("p");
                reason.textContent = "سبب الرفض: " + a.rejection_reason;
                box.append(reason);
            }
            if (a.status === "pending" ||
                a.status === "approved" ||
                a.status === "confirmed") {
                const actions = document.createElement("div");
                actions.className = "appointment-actions";
                const set = document.createElement("button");
                set.type = "button";
                set.textContent =
                    a.status === "pending" ? "موافقة وتحديد الساعة" : "تغيير الموعد";
                set.onclick = () => decideCenterAppointment(a, a.status === "pending" ? "confirm" : "reschedule");
                actions.append(set);
                if (a.status === "pending") {
                    const reject = document.createElement("button");
                    reject.type = "button";
                    reject.className = "btn btn-danger";
                    reject.textContent = "رفض";
                    reject.onclick = () => decideCenterAppointment(a, "reject");
                    actions.append(reject);
                }
                if (a.appointment_at && new Date(a.appointment_at) <= new Date()) {
                    const complete = document.createElement("button");
                    complete.type = "button";
                    complete.textContent = "تسجيل الزيارة مكتملة";
                    complete.onclick = () => decideCenterAppointment(a, "complete");
                    actions.append(complete);
                }
                box.append(actions);
            }
            card.append(box);
        });
        container.append(card);
        loadCenterDoctorScheduleEditor(doctor, scheduleBox, scheduleStatus);
    });
}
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
function centerBaghdadDateOffset(offset = 0) {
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
function centerDayLabel(value) {
    return value === centerBaghdadDateOffset(0)
        ? "اليوم"
        : value === centerBaghdadDateOffset(1)
            ? "غداً"
            : "اليوم أو غداً";
}
async function openAppointmentDateTimePicker(initialDate, initialTime = "09:00") {
    return new Promise((resolve) => {
        const overlay = document.createElement("div");
        overlay.className = "appointment-picker-overlay";
        overlay.innerHTML =
            '<form class="appointment-picker" role="dialog" aria-modal="true" aria-labelledby="appointmentPickerTitle"><div class="appointment-picker-head"><div class="appointment-picker-icon">▦</div><div><h3 id="appointmentPickerTitle">تحديد موعد المراجع</h3><p>اختر اليوم أو غداً ثم حدد ساعة الحضور</p></div></div><label for="appointmentPickerDate">يوم المراجعة</label><select id="appointmentPickerDate" required><option value="' +
                centerBaghdadDateOffset(0) +
                '">اليوم</option><option value="' +
                centerBaghdadDateOffset(1) +
                '">غداً</option></select><label for="appointmentPickerTime">ساعة الحضور</label><input id="appointmentPickerTime" type="time" required><p class="appointment-picker-error" aria-live="polite"></p><div class="appointment-picker-actions"><button type="submit">تأكيد الموعد</button><button type="button" class="picker-cancel">إلغاء</button></div></form>';
        const form = overlay.querySelector("form"), dateInput = overlay.querySelector("#appointmentPickerDate"), timeInput = overlay.querySelector("#appointmentPickerTime"), error = overlay.querySelector(".appointment-picker-error");
        if (!form || !dateInput || !timeInput || !error)
            return resolve(null);
        const today = centerBaghdadDateOffset(0), tomorrow = centerBaghdadDateOffset(1);
        if (initialDate === tomorrow)
            dateInput.value = tomorrow;
        timeInput.value = initialTime || "09:00";
        const close = (value) => {
            overlay.remove();
            resolve(value);
        };
        form.addEventListener("submit", (event) => {
            event.preventDefault();
            error.textContent = "";
            const date = dateInput.value, time = timeInput.value;
            if (![today, tomorrow].includes(date) ||
                !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
                error.textContent = "اختر اليوم أو غداً وساعة صحيحة.";
                return;
            }
            const iso = new Date(date + "T" + time + ":00+03:00").toISOString();
            if (new Date(iso) <= new Date()) {
                error.textContent = "اختر ساعة مستقبلية.";
                return;
            }
            close({ date, time, iso });
        });
        form
            .querySelector(".picker-cancel")
            ?.addEventListener("click", () => close(null));
        overlay.addEventListener("click", (event) => {
            if (event.target === overlay)
                close(null);
        });
        document.body.append(overlay);
        timeInput.focus();
    });
}
async function decideCenterAppointment(item, action) {
    let appointmentAt = null, rejectionReason = null;
    if (action === "confirm" || action === "reschedule") {
        const picked = await openAppointmentDateTimePicker(item.requested_date || "", item.appointment_at
            ? new Date(item.appointment_at).toLocaleTimeString("en-GB", {
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
            })
            : "09:00");
        if (!picked)
            return;
        appointmentAt = picked.iso;
    }
    else if (action === "reject") {
        rejectionReason = prompt("سبب رفض طلب الحجز:");
        if (!rejectionReason || !rejectionReason.trim()) {
            alert("سبب الرفض إلزامي.");
            return;
        }
    }
    const confirmation = action === "reject"
        ? "هل تريد رفض طلب الحجز؟"
        : action === "complete"
            ? "هل تريد تسجيل الزيارة مكتملة؟"
            : "هل تريد حفظ الموعد المحدد؟";
    if (!confirm(confirmation))
        return;
    const { data, error } = await haderDecideBooking(db, "center", {
        p_appointment_id: item.id,
        p_action: action,
        p_appointment_at: appointmentAt,
        p_rejection_reason: rejectionReason,
    });
    if (error || !data?.success) {
        showMessage("dashboardMessage", "تعذر تنفيذ العملية: " + (error?.message || "لم يتم التأكيد"), "error");
        return;
    }
    showMessage("dashboardMessage", "تم تحديث طلب الحجز بنجاح.", "success");
    await loadDashboard();
}
/* معلومات المركز */
function renderCenter(center) {
    $("centerName").textContent = center.name || "المركز الطبي";
    $("centerNameInfo").textContent = center.name || "—";
    $("centerCity").textContent = center.city || "—";
    $("centerAddress").textContent = center.address || "—";
    $("centerPhone").textContent = center.phone || "—";
    $("centerStatus").textContent = center.is_active ? "فعال" : "غير فعال";
    const mapContainer = $("centerMap");
    mapContainer.textContent = "";
    let mapUrl = null;
    try {
        const parsed = new URL(String(center.maps_url || ""));
        if (parsed.protocol === "https:" || parsed.protocol === "http:")
            mapUrl = parsed.href;
    }
    catch { }
    if (mapUrl) {
        const link = document.createElement("a");
        link.href = mapUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "فتح الموقع على الخريطة";
        mapContainer.appendChild(link);
    }
    else {
        mapContainer.textContent = "غير متوفر";
    }
}
/* عرض الأطباء والحجوزات */
function renderDoctors(doctors, appointments) {
    const container = $("doctorsContainer");
    const pending = appointments.filter((a) => a.status === "pending");
    const approved = appointments.filter((a) => a.status === "approved");
    $("doctorsCount").textContent = String(doctors.length);
    $("appointmentsCount").textContent = String(appointments.length);
    $("pendingCount").textContent = String(pending.length);
    $("approvedCount").textContent = String(approved.length);
    if (!doctors.length) {
        container.innerHTML = `
      <div class="card empty">
        لا يوجد أطباء مرتبطون بهذا المركز حالياً.
        <br>
        يرجى مراجعة إدارة المنصة لإضافة الأطباء وربطهم بالمركز.
      </div>
    `;
        return;
    }
    container.innerHTML = doctors
        .map((doctor) => {
        const doctorAppointments = appointments.filter((appointment) => appointment.doctor_id === doctor.doctor_id);
        return `
      <section class="doctor-card">

        <div class="doctor-head">
          <h3>د. ${escapeHTML(doctor.full_name || "طبيب")}</h3>

          <div class="doctor-details">
            <span>
              الاختصاص:
              ${escapeHTML(doctor.specialty || "غير محدد")}
            </span>

            <span>
              المؤهل:
              ${escapeHTML(doctor.qualification || "غير محدد")}
            </span>

            <span>
              سنوات الخبرة:
              ${escapeHTML(doctor.experience_years ?? "غير محدد")}
            </span>

            <span>
              أجرة الاستشارة:
              ${escapeHTML(doctor.consultation_fee ?? "غير محددة")}
            </span>
          </div>
        </div>

        <div class="appointments">

          <h3>
            حجوزات الطبيب (${doctorAppointments.length})
          </h3>

          ${doctorAppointments.length
            ? doctorAppointments
                .map((appointment) => renderAppointment(appointment))
                .join("")
            : `
                <div class="empty">
                  لا توجد حجوزات مسجلة لهذا الطبيب حالياً.
                </div>
              `}

        </div>

      </section>
    `;
    })
        .join("");
}
/* بطاقة الحجز */
function renderAppointment(appointment) {
    const pending = appointment.status === "pending";
    return `
    <div class="appointment">

      <div class="appointment-top">
        <strong>
          المراجع: ${escapeHTML(appointment.patient_name || "غير معروف")}
        </strong>

        <span class="badge ${statusClass(appointment.status)}">
          ${escapeHTML(statusText(appointment.status))}
        </span>
      </div>

      <div class="appointment-info">

        <div>
          <strong>الطبيب:</strong>
          ${escapeHTML(appointment.doctor_name || "—")}
        </div>

        <div>
          <strong>موعد الحجز:</strong>
          ${escapeHTML(formatDate(appointment.appointment_at))}
        </div>

        <div>
          <strong>تاريخ الطلب:</strong>
          ${escapeHTML(formatDate(appointment.created_at))}
        </div>

      </div>

      ${pending
        ? `
            <div class="appointment-actions">

              <button
                class="btn btn-success"
                onclick="updateAppointment('${escapeHTML(appointment.id)}','approved',this)"
              >
                قبول الحجز
              </button>

              <button
                class="btn btn-danger"
                onclick="updateAppointment('${escapeHTML(appointment.id)}','rejected',this)"
              >
                رفض الحجز
              </button>

            </div>
          `
        : ""}

    </div>
  `;
}
/* قبول أو رفض الحجز */
async function updateAppointment(appointmentId, newStatus, button) {
    if (!["approved", "rejected"].includes(newStatus))
        return;
    const action = newStatus === "approved" ? "قبول" : "رفض";
    const confirmed = confirm(`هل أنت متأكد من ${action} هذا الحجز؟`);
    if (!confirmed)
        return;
    if (button)
        button.disabled = true;
    try {
        const { data, error } = await db.rpc("center_update_appointment", {
            p_appointment_id: appointmentId,
            p_new_status: newStatus,
        });
        if (error) {
            throw new Error(error.message || "تعذر تحديث الحجز.");
        }
        if (data !== true) {
            throw new Error("لم يتم تحديث الحجز. ربما تم التعامل معه مسبقاً.");
        }
        showMessage("dashboardMessage", newStatus === "approved" ? "تم قبول الحجز بنجاح." : "تم رفض الحجز بنجاح.", "success");
        await loadDashboard();
    }
    catch (error) {
        showMessage("dashboardMessage", portalErrorMessage(error) || "حدث خطأ أثناء تحديث الحجز.", "error");
        if (button)
            button.disabled = false;
    }
}
/* تسجيل الخروج */
async function logout() {
    const confirmed = confirm("هل تريد تسجيل الخروج؟");
    if (!confirmed)
        return;
    const { error } = await db.auth.signOut();
    if (error) {
        alert("تعذر تسجيل الخروج: " + error.message);
        return;
    }
    currentCenterData = null;
    $("loginForm").reset();
    clearMessage("loginMessage");
    clearMessage("dashboardMessage");
    showLogin();
}
/* استعادة الجلسة عند فتح الصفحة */
async function initializePage() {
    try {
        const { data: { session }, error, } = await db.auth.getSession();
        if (error)
            throw error;
        if (!session) {
            showLogin();
            return;
        }
        const valid = await verifyCenterAccount();
        if (!valid)
            return;
        showDashboard();
        await loadDashboard();
    }
    catch (error) {
        console.error("Initialization error:", error);
        showLogin();
        showMessage("loginMessage", "تعذر التحقق من الجلسة. يرجى تسجيل الدخول مجدداً.", "error");
    }
}
/* متابعة انتهاء الجلسة وتغييرات الدخول */
db.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT" || !session) {
        currentCenterData = null;
        showLogin();
    }
});
initializePage();
