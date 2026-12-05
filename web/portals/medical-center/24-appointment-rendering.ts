/* بطاقة الحجز */
function renderAppointment(appointment: CenterAppointment) {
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

      ${
        pending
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
          : ""
      }

    </div>
  `;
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

