function scheduleInput(id: string): HTMLInputElement {
  const input = document.getElementById(id);
  if (!(input instanceof HTMLInputElement))
    throw new Error("تعذر قراءة حقل الدوام");
  return input;
}
