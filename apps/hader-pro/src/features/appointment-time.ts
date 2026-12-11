/** Preserve existing zoned input. A local date and time mean Baghdad wall time. */
export function appointmentTime(raw: string): string {
  const input = raw.trim().replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 1632));
  const local = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(input);
  return local ? local[1] + 'T' + local[2] + ':00+03:00' : input;
}
