/** Accept only the signed production HTTPS origin; never fall back to a developer or QA address. */
export function resolveBackendOrigin(productionOrigin: unknown, retiredQAOrigin?: unknown): string | undefined {
  if (retiredQAOrigin !== undefined || typeof productionOrigin !== 'string') return undefined;
  try {
    const candidate = new URL(productionOrigin);
    return candidate.protocol === 'https:' &&
      (productionOrigin === candidate.origin || productionOrigin === candidate.origin + '/')
      ? candidate.origin : undefined;
  } catch {
    return undefined;
  }
}
