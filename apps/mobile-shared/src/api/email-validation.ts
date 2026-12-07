/** Preserve the onboarding form's existing email shape check without backtracking.
 * Django remains authoritative for account registration.
 */
export function isOnboardingEmail(value: string): boolean {
  if (value.length > 150 || /\s/.test(value)) return false;
  const at = value.indexOf('@');
  if (at <= 0 || value.indexOf('@', at + 1) !== -1) return false;
  const dot = value.indexOf('.', at + 2);
  return dot !== -1 && dot < value.length - 1;
}
