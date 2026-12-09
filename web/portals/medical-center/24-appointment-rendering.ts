/* بطاقة الحجز */
function renderAppointment(appointment: CenterAppointment) {
  const pending = appointment.status === "pending";

  return haderNode("div", { class: "appointment" },
    haderNode("div", { class: "appointment-top" },
      haderNode("strong", {}, "المراجع: " + (appointment.patient_name || "غير معروف")),
      haderNode("span", { class: "badge " + statusClass(appointment.status) }, statusText(appointment.status))),
    haderNode("div", { class: "appointment-info" },
      haderNode("div", {}, haderNode("strong", {}, "الطبيب: "), appointment.doctor_name || "—"),
      haderNode("div", {}, haderNode("strong", {}, "موعد الحجز: "), formatDate(appointment.appointment_at)),
      haderNode("div", {}, haderNode("strong", {}, "تاريخ الطلب: "), formatDate(appointment.created_at))),
    pending ? haderNode("div", { class: "appointment-actions" },
      haderButton("قبول الحجز", "btn btn-success", button => updateAppointment(appointment.id, "approved", button)),
      haderButton("رفض الحجز", "btn btn-danger", button => updateAppointment(appointment.id, "rejected", button))) : null,
  );
}

/* قبول أو رفض الحجز */
async function updateAppointment(
  appointmentId: string,
  newStatus: string,
  button: HTMLButtonElement,
) {
  if (!["approved", "rejected"].includes(newStatus)) return;

  const action = newStatus === "approved" ? "قبول" : "رفض";

  const confirmed = confirm(`هل أنت متأكد من ${action} هذا الحجز؟`);

  if (!confirmed) return;

  if (button) button.disabled = true;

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

    showMessage(
      "dashboardMessage",
      newStatus === "approved" ? "تم قبول الحجز بنجاح." : "تم رفض الحجز بنجاح.",
      "success",
    );

    await loadDashboard();
  } catch (error) {
    showMessage(
      "dashboardMessage",
      portalErrorMessage(error) || "حدث خطأ أثناء تحديث الحجز.",
      "error",
    );

    if (button) button.disabled = false;
  }
}

