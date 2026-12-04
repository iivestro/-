bindPortalControls({
  "loadAppointments": ["click", () => loadAppointments()],
  "loadRepManagement": ["click", () => loadRepManagement()],
  "logoutDoctor": ["click", () => logoutDoctor()],
  "loginDoctor": ["click", () => loginDoctor()],
  "showDoctorPanel-appointments": ["click", () => showDoctorPanel('appointments')],
  "showDoctorPanel-approvals": ["click", () => showDoctorPanel('approvals')],
  "showDoctorPanel-reps": ["click", () => showDoctorPanel('reps')],
  "HaderNav-more": ["click", () => (window as Window & { HaderNav?: { more(): void } }).HaderNav?.more()],
  "saveSchedule": ["click", () => saveSchedule()],
  "addRepVisitSlot": ["click", () => addRepVisitSlot()],
  "loadRepBookings": ["click", () => loadRepBookings()],
});
