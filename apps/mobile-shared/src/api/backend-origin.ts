/** Only the signed production configuration may select a backend. */
export function resolveBackendOrigin(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const candidate = new URL(value);
    return candidate.protocol === "https:" &&
      (value === candidate.origin || value === candidate.origin + "/")
      ? candidate.origin
      : undefined;
  } catch {
    return undefined;
  }
}
