bindPortalControls({
  "logout": ["click", () => logout()],
  "showSection-doctors": ["click", (control) => showSection('doctors', control)],
  "showSection-bookings": ["click", (control) => showSection('bookings', control)],
  "refreshAll": ["click", () => refreshAll()],
});
