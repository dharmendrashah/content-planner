export interface QueuedJob {
  readonly id: string;
  readonly data: unknown;
}

/** The part of pg-boss that draining needs, so it can be tested without a database. */
export interface JobQueue {
  fetch(name: string, options: { batchSize: number }): Promise<QueuedJob[]>;
  complete(name: string, id: string): Promise<unknown>;
  fail(name: string, id: string, data?: unknown): Promise<unknown>;
}

export interface DrainResult {
  readonly completed: number;
  readonly failed: number;
}

/**
 * Runs every job that is due, then stops. Serverless functions cannot hold a long-lived worker,
 * so each tick takes what is ready. A failed job goes back to the queue under its own retry policy.
 */
export const drainQueue = async (
  queue: JobQueue,
  name: string,
  handle: (job: QueuedJob) => Promise<void>,
  options: { batchSize?: number; maxJobs?: number } = {},
): Promise<DrainResult> => {
  const batchSize = options.batchSize ?? 10;
  const maxJobs = options.maxJobs ?? 100;
  let completed = 0;
  let failed = 0;

  while (completed + failed < maxJobs) {
    const jobs = await queue.fetch(name, { batchSize });
    if (jobs.length === 0) break;
    for (const job of jobs) {
      try {
        await handle(job);
        await queue.complete(name, job.id);
        completed++;
      } catch (error) {
        await queue.fail(name, job.id, { message: error instanceof Error ? error.message : String(error) });
        failed++;
      }
    }
  }
  return { completed, failed };
};
