function setPatientDayOptions(select: HTMLSelectElement) {
  select.replaceChildren(
    new Option("اليوم", baghdadDateOffset(0)),
    new Option("غداً", baghdadDateOffset(1)),
    new Option("بعد غد", baghdadDateOffset(2)),
  );
}
function patientAppointmentDayTime(appointmentAt: string | null, requestedDate: string) {
  return haderAppointmentDayTime(appointmentAt, requestedDate, "موعدك: ");
}
function appendQueuePosition(
  card: HTMLElement,
  queueMap: Map<string, QueuePosition>,
  serviceType: string,
  appointmentId: string,
) {
  const queue = queueMap.get(serviceType + ":" + appointmentId);
  if (!queue) return;
  const item = document.createElement("p");
  item.className = "status-box status-pending";
  item.textContent =
    "دورك رقم " +
    queue.queue_position +
    " — قبلك " +
    queue.patients_ahead +
    " مراجع.";
  card.append(item);
}
