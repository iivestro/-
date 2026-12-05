"use strict";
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
