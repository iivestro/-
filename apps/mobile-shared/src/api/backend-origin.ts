/** Only the signed production configuration may select a backend. */
export function resolveBackendOrigin(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const candidate = new URL(value);
    if (candidate.protocol === "https:" &&
      (value === candidate.origin || value === candidate.origin + "/")) {
      return candidate.origin;
    }
  } catch {
    // Invalid URLs, like non-canonical origins, are rejected below.
  }
  return undefined;
}
