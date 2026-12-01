export function configureNotificationNavigation(doc: Document, search: string): void {
  if (new URLSearchParams(search).get("from") !== "patient") return;
  const back = doc.getElementById("haderNotificationBack");
  if (!(back instanceof HTMLAnchorElement)) return;
  back.href = "./patients.html";
  back.textContent = "العودة إلى بوابة المراجع";
}
configureNotificationNavigation(document, location.search);
