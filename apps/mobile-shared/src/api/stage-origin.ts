/** Development and isolated QA builds are the only channels with a backend. */
export function resolveStageOrigin(
  development: boolean,
  developerOrigin: string | undefined,
  qaOrigin: unknown,
): string | undefined {
  const value: unknown = development ? developerOrigin ?? qaOrigin : qaOrigin;
  if (typeof value !== "string") return undefined;
  try {
    const candidate = new URL(value);
    return candidate.protocol === "https:" && (value === candidate.origin || value === candidate.origin + "/")
      ? candidate.origin : undefined;
  } catch {
    return undefined;
  }
}
