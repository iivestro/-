/** Signed build configuration determines the backend for each release channel. */
export function resolveBackendOrigin(
  development: boolean,
  developerOrigin: string | undefined,
  qaOrigin: unknown,
  productionOrigin: unknown,
): string | undefined {
  if (productionOrigin !== undefined && qaOrigin !== undefined) return undefined;
  const value: unknown =
    productionOrigin === undefined
      ? development
        ? (developerOrigin ?? qaOrigin)
        : qaOrigin
      : productionOrigin;
  if (typeof value !== 'string') return undefined;
  try {
    const candidate = new URL(value);
    return candidate.protocol === 'https:' &&
      (value === candidate.origin || value === candidate.origin + '/')
      ? candidate.origin
      : undefined;
  } catch {
    return undefined;
  }
}
