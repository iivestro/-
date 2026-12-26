// Only independent reads belong here. Keep mutations sequential and verified.
// Do not publish partial data, or unlock a screen while the other read is still running.
export async function parallelReads<A,B>(
  first: () => Promise<A>,
  second: () => Promise<B>,
): Promise<[A,B]> {
  const [a,b] = await Promise.allSettled([
    Promise.resolve().then(first),
    Promise.resolve().then(second),
  ]);
  if (a.status === 'rejected') throw a.reason;
  if (b.status === 'rejected') throw b.reason;
  return [a.value,b.value];
}
