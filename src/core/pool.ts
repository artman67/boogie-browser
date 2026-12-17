// A small worker pool for async work over a list.

/**
 * Run `fn` over `items` with at most `limit` in flight. Results keep the input order. After the
 * first failure, or once `signal` aborts, no new item starts; the ones already running are waited
 * for (so nothing is still writing when this returns), then the first error (or the abort reason)
 * is thrown.
 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
  signal?: AbortSignal,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failure = null as { error: unknown } | null; // "as": it is set inside the workers
  const worker = async () => {
    while (!failure && !signal?.aborted && next < items.length) {
      const i = next++;
      try {
        results[i] = await fn(items[i], i);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  if (failure) throw failure.error;
  signal?.throwIfAborted();
  return results;
}
