export interface PoolOptions<T> {
  readonly concurrency: number;
  /** Time on the `now` clock after which no new item is started. */
  readonly deadline: number;
  readonly now: () => number;
  readonly onError?: (item: T, error: unknown) => void;
}

export interface PoolResult {
  readonly handled: number;
  readonly skipped: number;
}

/**
 * Runs the work for each item a few at a time. One item failing does not stop the others, and once the deadline
 * has passed the rest are left for the next pass instead of being started.
 */
export const forEachWithinDeadline = async <T>(items: readonly T[], options: PoolOptions<T>, work: (item: T) => Promise<void>): Promise<PoolResult> => {
  let next = 0;
  let handled = 0;
  const lane = async (): Promise<void> => {
    while (next < items.length && options.now() < options.deadline) {
      const item = items[next++] as T;
      try {
        await work(item);
      } catch (error) {
        options.onError?.(item, error);
      }
      handled++;
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, options.concurrency) }, lane));
  return { handled, skipped: items.length - handled };
};
