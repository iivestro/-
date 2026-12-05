/** Read the per-run synthetic credential without a fixed fallback. */
export function requireFixtureCredential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error("Missing disposable fixture credential: " + name);
  return value;
}
