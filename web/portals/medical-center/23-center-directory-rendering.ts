/* معلومات المركز */
function renderCenter(center: MedicalCenter) {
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
  } catch {}
  if (mapUrl) {
    const link = document.createElement("a");

    link.href = mapUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "فتح الموقع على الخريطة";

    mapContainer.appendChild(link);
  } else {
    mapContainer.textContent = "غير متوفر";
  }
}

/* عرض الأطباء والحجوزات */
function renderDoctors(
  doctors: CenterDoctor[],
  appointments: CenterAppointment[],
) {
  const container = $("doctorsContainer");

  const pending = appointments.filter((a) => a.status === "pending");
  const approved = appointments.filter((a) => a.status === "approved");

  $("doctorsCount").textContent = String(doctors.length);
  $("appointmentsCount").textContent = String(appointments.length);
  $("pendingCount").textContent = String(pending.length);
  $("approvedCount").textContent = String(approved.length);

  if (!doctors.length) {
    container.replaceChildren(haderNode("div", {"class":"card empty"},
    "لا يوجد أطباء مرتبطون بهذا المركز حالياً.",
    haderNode("br", {}),
    "يرجى مراجعة إدارة المنصة لإضافة الأطباء وربطهم بالمركز."
  ));
    return;
  }

  container.replaceChildren(...doctors
    .map((doctor) => {
      const doctorAppointments = appointments.filter(
        (appointment) => appointment.doctor_id === doctor.doctor_id,
      );

      return haderNode("section", { class: "doctor-card" },
        haderNode("div", { class: "doctor-head" },
          haderNode("h3", {}, "د. " + (doctor.full_name || "طبيب")),
          haderNode("div", { class: "doctor-details" },
            haderNode("span", {}, "الاختصاص: " + (doctor.specialty || "غير محدد")),
            haderNode("span", {}, "المؤهل: " + (doctor.qualification || "غير محدد")),
            haderNode("span", {}, "سنوات الخبرة: " + (doctor.experience_years ?? "غير محدد")),
            haderNode("span", {}, "أجرة الاستشارة: " + (doctor.consultation_fee ?? "غير محددة")))),
        haderNode("div", { class: "appointments" },
          haderNode("h3", {}, "حجوزات الطبيب (" + doctorAppointments.length + ")"),
          ...(doctorAppointments.length ? doctorAppointments.map(renderAppointment) :
            [haderNode("div", { class: "empty" }, "لا توجد حجوزات مسجلة لهذا الطبيب حالياً.")]))));
    })
  );
}

