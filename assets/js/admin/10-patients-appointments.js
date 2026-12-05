"use strict";
/* جلب المراجعين وأرقامهم */
async function loadBalsams() {
    const tbody = document.getElementById("patientsTable");
    setText("errorBalsams", "");
    tbody.innerHTML = "<tr><td colspan='6'>جارٍ التحميل...</td></tr>";
    const { data, error } = await db
        .from("profiles")
        .select("id,full_name,age,governorate,role,approval_status,created_at")
        .eq("role", "patient")
        .order("created_at", { ascending: false });
    if (error) {
        tbody.innerHTML = "";
        setText("errorBalsams", "تعذر تحميل المراجعين: " + error.message);
        return;
    }
    adminState.patientList = data || [];
    const ids = adminState.patientList.map((p) => p.id).filter(Boolean);
    if (ids.length) {
        const result = await haderServiceRpc(db, "admin_get_profile_phones", {
            p_profile_ids: ids,
        });
        if (result.error) {
            setText("errorBalsams", "تعذر تحميل أرقام الهواتف: " + result.error.message);
            adminState.patientList = adminState.patientList.map((p) => ({ ...p, phone: "" }));
        }
        else {
            const phones = new Map((result.data || []).map((x) => [x.profile_id, x.phone]));
            adminState.patientList = adminState.patientList.map((p) => ({
                ...p,
                phone: phones.get(p.id) || "",
            }));
        }
    }
    renderBalsams();
}
function appointmentStatusLabel(status) {
    const labels = {
        pending: "بانتظار التأكيد",
        approved: "تمت الموافقة",
        confirmed: "مؤكد",
        completed: "مكتمل",
        cancelled: "ملغي",
        rejected: "مرفوض",
    };
    return labels[status] || status || "غير محدد";
}
function appointmentDateLabel(value) {
    if (!value)
        return "غير محدد";
    const date = new Date(value);
    if (Number.isNaN(date.getTime()))
        return "غير محدد";
    return date.toLocaleString("ar-IQ", {
        dateStyle: "medium",
        timeStyle: "short",
    });
}
async function loadAppointments() {
    const tbody = document.getElementById("appointmentsTable");
    if (!tbody)
        return;
    setText("appointmentsError", "");
    if (!adminState.appointmentList.length)
        tbody.innerHTML =
            "<tr><td colspan='6' class='empty-state'>جارٍ تحميل الحجوزات...</td></tr>";
    const [independent, center] = await Promise.all([
        db
            .from("appointments")
            .select(`
   id,patient_id,doctor_id,requested_date,appointment_at,status,created_at,rejection_reason,
   patient:profiles!appointments_patient_id_fkey(full_name),
   doctor:doctors!appointments_doctor_id_fkey(
    profile:profiles!doctors_profile_id_fkey(full_name),
    specialty:specialties!doctors_specialty_id_fkey(name_ar)
   )
  `)
            .order("created_at", { ascending: false })
            .overrideTypes(),
        db
            .from("center_appointments")
            .select("id,patient_id,center_id,center_doctor_id,requested_date,appointment_at,status,created_at,rejection_reason,center_doctors(full_name,specialty),medical_centers(name)")
            .order("created_at", { ascending: false })
            .overrideTypes(),
    ]);
    if (independent.error) {
        setText("appointmentsError", "تعذر تحميل حجوزات الأطباء المستقلين: " + independent.error.message);
        return;
    }
    if (center.error) {
        setText("appointmentsError", "تعذر تحميل حجوزات المراكز: " + center.error.message);
        return;
    }
    const centerRows = center.data || [];
    const ids = [...new Set(centerRows.map((a) => a.patient_id).filter(Boolean))];
    let patientMap = new Map();
    if (ids.length) {
        const p = await db.from("profiles").select("id,full_name").in("id", ids);
        if (p.error) {
            setText("appointmentsError", "تعذر تحميل أسماء مراجعي المراكز: " + p.error.message);
            return;
        }
        patientMap = new Map((p.data || []).map((x) => [x.id, x.full_name]));
    }
    const mappedCenter = centerRows.map((a) => ({
        ...a,
        is_center: true,
        center_name: a.medical_centers?.name || "",
        patient: { full_name: patientMap.get(a.patient_id) || "" },
        doctor: {
            profile: { full_name: a.center_doctors?.full_name || "" },
            specialty: { name_ar: a.center_doctors?.specialty || "" },
        },
    }));
    adminState.appointmentList = [...(independent.data || []), ...mappedCenter];
    const allIds = [
        ...new Set(adminState.appointmentList.map((a) => a.patient_id).filter(Boolean)),
    ];
    if (allIds.length) {
        const result = await haderServiceRpc(db, "admin_get_profile_phones", {
            p_profile_ids: allIds,
        });
        if (result.error) {
            setText("appointmentsError", "تعذر تحميل أرقام هواتف المراجعين: " + result.error.message);
        }
        else {
            const phones = new Map((result.data || []).map((x) => [x.profile_id, x.phone]));
            adminState.appointmentList = adminState.appointmentList.map((a) => ({
                ...a,
                patient: {
                    ...(a.patient || {}),
                    phone: phones.get(a.patient_id) || a.patient?.phone || "",
                },
            }));
        }
    }
    renderAppointments();
}
function renderAppointments() {
    const tbody = document.getElementById("appointmentsTable");
    if (!tbody)
        return;
    const term = (document.getElementById("bookingSearch")?.value || "")
        .trim()
        .toLowerCase();
    const filtered = adminState.appointmentList.filter((a) => {
        const patient = a.patient || {}, doctor = a.doctor?.profile || {};
        const specialty = a.doctor?.specialty?.name_ar || "";
        const status = appointmentStatusLabel(a.status);
        return [
            patient.full_name,
            patient.phone,
            doctor.full_name,
            specialty,
            a.center_name,
            status,
            a.status,
        ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(term);
    });
    setText("bookingCount", filtered.length + " حجز");
    if (!filtered.length) {
        tbody.innerHTML =
            "<tr><td colspan='6' class='empty-state'>لا توجد حجوزات مطابقة للبحث.</td></tr>";
        return;
    }
    tbody.innerHTML = filtered
        .map((a) => {
        const patient = a.patient || {}, doctor = a.doctor?.profile || {};
        const specialty = (a.doctor?.specialty?.name_ar || "غير محدد") +
            (a.center_name ? " — " + a.center_name : "");
        const status = a.status || "";
        const statusClass = [
            "pending",
            "approved",
            "confirmed",
            "completed",
            "cancelled",
            "rejected",
        ].includes(status)
            ? status
            : "";
        return `<tr>
   <td>${escapeHTML(patient.full_name || "غير محدد")}</td>
   <td>${escapeHTML(patient.phone || "غير مسجل")}</td>
   <td>${escapeHTML(doctor.full_name || "غير محدد")}</td>
   <td>${escapeHTML(specialty)}</td>
   <td>${escapeHTML(a.requested_date ? (a.appointment_at ? appointmentDateLabel(a.appointment_at) : a.requested_date + " — بانتظار تحديد الساعة") : appointmentDateLabel(a.appointment_at))}</td>
   <td><span class="booking-status ${statusClass}">${escapeHTML(appointmentStatusLabel(status))}</span></td>
  </tr>`;
    })
        .join("");
}
function getStatusLabel(status) {
    const labels = {
        pending: "بانتظار الموافقة",
        approved: "مقبول",
        rejected: "مرفوض",
        suspended: "موقوف",
    };
    return labels[status] || status || "غير محدد";
}
function renderBalsams() {
    const tbody = document.getElementById("patientsTable");
    const term = document.getElementById("search").value.trim().toLowerCase();
    const filtered = adminState.patientList.filter((p) => (p.full_name || "").toLowerCase().includes(term) ||
        (p.phone || "").toLowerCase().includes(term) ||
        (p.governorate || "").toLowerCase().includes(term));
    if (!filtered.length) {
        tbody.innerHTML = "<tr><td colspan='6'>لا توجد نتائج.</td></tr>";
        return;
    }
    tbody.innerHTML = filtered
        .map((p) => {
        const status = p.approval_status, approved = status === "approved", rejected = status === "rejected";
        const date = p.created_at
            ? new Date(p.created_at).toLocaleDateString("ar-IQ")
            : "—";
        let actions = "";
        if (status === "pending") {
            actions = `<div class="patient-actions">
    <button class="approve-btn" onclick="updateBalsamStatus('${p.id}','approved',this)">قبول</button>
    <button class="reject-btn" onclick="updateBalsamStatus('${p.id}','rejected',this)">رفض</button>
   </div>`;
        }
        return `<tr>
   <td>${escapeHTML(p.full_name || "غير محدد")}</td>
   <td>${escapeHTML(p.phone || "غير مسجل")}</td>
   <td>${escapeHTML(p.governorate || "غير محددة")}</td>
   <td><span class="status ${approved ? "approved" : rejected ? "rejected" : ""}">${escapeHTML(getStatusLabel(status))}</span>${actions}</td>
   <td>${date}</td>
   <td><button class="btn-light" onclick="editBalsam('${p.id}')">تعديل البيانات</button></td>
  </tr>`;
    })
        .join("");
}
async function editBalsam(id) {
    const p = adminState.patientList.find((x) => x.id === id);
    if (!p)
        return;
    const full_name = prompt("اسم المراجع:", p.full_name || "");
    if (full_name === null)
        return;
    const phone = prompt("رقم الهاتف:", p.phone || "");
    if (phone === null)
        return;
    const ageText = prompt("العمر:", String(p.age ?? ""));
    if (ageText === null)
        return;
    const governorate = prompt("المحافظة:", p.governorate || "");
    if (governorate === null)
        return;
    const approval_status = prompt("حالة الحساب: pending أو approved أو rejected", p.approval_status || "pending");
    if (approval_status === null)
        return;
    if (!["pending", "approved", "rejected"].includes(approval_status.trim())) {
        alert("الحالة غير صحيحة.");
        return;
    }
    const age = ageText.trim() === "" ? null : Number(ageText);
    if (age !== null && (!Number.isInteger(age) || age < 1 || age > 120)) {
        alert("العمر يجب أن يكون بين 1 و120.");
        return;
    }
    const { error } = await db
        .from("profiles")
        .update({
        full_name: full_name.trim(),
        age,
        governorate: governorate.trim(),
        approval_status: approval_status.trim(),
        updated_at: new Date().toISOString(),
    })
        .eq("id", id)
        .eq("role", "patient");
    if (error) {
        setText("errorBalsams", "تعذر تعديل بيانات المراجع: " + error.message);
        return;
    }
    const phoneResult = await haderServiceRpc(db, "admin_update_profile_phone", {
        p_profile_id: id,
        p_phone: phone.trim(),
    });
    if (phoneResult.error) {
        setText("errorBalsams", "تم تعديل البيانات، لكن تعذر تحديث رقم الهاتف: " +
            phoneResult.error.message);
        await loadBalsams();
        return;
    }
    setText("message", "تم تحديث بيانات المراجع ورقم هاتفه بنجاح.");
    await Promise.all([loadBalsams(), refreshDashboard()]);
}
async function updateBalsamStatus(id, newStatus, button) {
    const isApprove = newStatus === "approved";
    if (!confirm(isApprove
        ? "هل تريد قبول حساب هذا المراجع؟"
        : "هل تريد رفض حساب هذا المراجع؟"))
        return;
    button.disabled = true;
    setText("message", "جارٍ تحديث حالة الحساب...");
    setText("errorBalsams", "");
    const { data, error } = await db
        .from("profiles")
        .update({
        approval_status: newStatus,
        updated_at: new Date().toISOString(),
    })
        .eq("id", id)
        .eq("role", "patient")
        .eq("approval_status", "pending")
        .select("id");
    if (error || !data?.length) {
        setText("message", "");
        setText("errorBalsams", error
            ? "فشل تحديث الحساب: " + error.message
            : "لم يتم تحديث الحساب. تحقق من صلاحيات RLS أو حالة الحساب.");
        button.disabled = false;
        return;
    }
    setText("message", isApprove ? "تم قبول حساب المراجع بنجاح." : "تم رفض حساب المراجع بنجاح.");
    await Promise.all([loadBalsams(), refreshDashboard()]);
}
