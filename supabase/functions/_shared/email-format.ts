/** Preserve the existing email-format policy without ambiguous regex backtracking. */
export function isLegacyEmailFormat(email: string): boolean {
  const at = email.indexOf("@");
  const dot = email.indexOf(".", at + 2);
  return (
    at > 0 &&
    email.indexOf("@", at + 1) === -1 &&
    !/\s/.test(email) &&
    dot !== -1 &&
    dot < email.length - 1
  );
}
