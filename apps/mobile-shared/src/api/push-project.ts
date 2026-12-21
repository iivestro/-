/** Never route push registration to a different or malformed Expo project. */
export function resolvePushProjectId(...candidates: unknown[]): string | undefined {
  const ids = candidates.filter((value) => value !== undefined && value !== null && value !== '');
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const normalized: string[] = [];
  for (const id of ids) {
    if (typeof id !== 'string' || !uuid.test(id) || id === '00000000-0000-0000-0000-000000000000')
      return undefined;
    normalized.push(id.toLowerCase());
  }
  // If no project is configured, the first element is undefined.
  const first = normalized[0];
  return normalized.every((id) => id === first) ? first : undefined;
}
