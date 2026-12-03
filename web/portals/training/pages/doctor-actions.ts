bindPortalControls({
  "loadAppointments": ["click", () => loadAppointments()],
  "loadRepManagement": ["click", () => loadRepManagement()],
  "logoutDoctor": ["click", () => logoutDoctor()],
  "loginDoctor": ["click", () => loginDoctor()],
  "showDoctorPanel-appointments": ["click", () => showDoctorPanel('appointments')],
  "showDoctorPanel-reps": ["click", () => showDoctorPanel('reps')],
  "showDoctorPanel-schedule": ["click", () => showDoctorPanel('schedule')],
  "saveSchedule": ["click", () => saveSchedule()],
  "addRepVisitSlot": ["click", () => addRepVisitSlot()],
  "loadRepBookings": ["click", () => loadRepBookings()],
});
