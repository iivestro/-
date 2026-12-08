// Bound the UI wait independently of native fetch/AbortController behavior.
export const sessionDeadline = 10000;
export async function withSessionDeadline<T>(
  operation: () => Promise<T>,
  ms = sessionDeadline,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Session verification timed out')), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
