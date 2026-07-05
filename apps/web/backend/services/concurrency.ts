/**
 * Run async tasks with bounded concurrency using a worker-pool pattern.
 * Workers pull from a shared index counter so items are processed in order
 * and the pool never exceeds `limit` concurrent tasks.
 */
export async function limitConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) {
    return [];
  }

  const results: R[] = new Array(items.length);
  let index = 0;

  const worker = async () => {
    while (index < items.length) {
      const currentIdx = index++;
      try {
        results[currentIdx] = await fn(items[currentIdx]);
      } catch (err) {
        console.error("Concurrency worker error:", err);
      }
    }
  };

  const pool = Array.from({ length: Math.min(limit, items.length) }, worker);
  await Promise.all(pool);
  return results;
}
