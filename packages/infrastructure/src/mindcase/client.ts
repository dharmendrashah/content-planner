import { randomUUID } from "node:crypto";
import { z } from "zod";

const BASE_URL = "https://api.mindcase.co/v1";

const JobSchema = z.object({
  job_id: z.string().optional(),
  status: z.string(),
  data: z.array(z.unknown()).optional(),
  truncated: z.boolean().optional(),
  error: z.string().nullish(),
  error_code: z.string().nullish(),
  retryable: z.boolean().nullish(),
});
type Job = z.infer<typeof JobSchema>;

const BalanceSchema = z.object({ usd_remaining: z.number() });
const ErrorBodySchema = z.object({ error: z.object({ code: z.string().optional(), message: z.string().optional() }).optional() });

export type MindcaseErrorKind = "balance" | "params" | "rate_limited" | "auth" | "failed";

export class MindcaseError extends Error {
  constructor(
    readonly kind: MindcaseErrorKind,
    message: string,
    readonly agent: string,
  ) {
    super(message);
    this.name = "MindcaseError";
  }
}

export interface MindcaseOptions {
  readonly apiKey: string;
  readonly fetch?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly pollMs?: number;
  readonly maxWaitMs?: number;
  readonly maxAttempts?: number;
}

const END_STATES = ["failed", "cancelled", "rejected_balance"];

export class MindcaseClient {
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly pollMs: number;
  private readonly maxWaitMs: number;
  private readonly maxAttempts: number;

  constructor(private readonly options: MindcaseOptions) {
    this.fetchImpl = options.fetch ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.pollMs = options.pollMs ?? 2000;
    this.maxWaitMs = options.maxWaitMs ?? 600_000;
    this.maxAttempts = options.maxAttempts ?? 3;
  }

  async run(agent: string, params: Record<string, unknown>): Promise<unknown[]> {
    const idempotencyKey = randomUUID();
    let job = await this.start(agent, params, idempotencyKey);
    const deadline = Date.now() + this.maxWaitMs;

    while (job.status !== "completed") {
      if (END_STATES.includes(job.status) || job.status === "failed") throw this.jobError(agent, job);
      if (!job.job_id) throw new MindcaseError("failed", `${agent} returned no job id`, agent);
      if (Date.now() > deadline) throw new MindcaseError("failed", `${agent} did not finish in time`, agent);
      await this.sleep(this.pollMs);
      job = await this.results(agent, job.job_id);
    }

    if (job.truncated && job.job_id) job = await this.results(agent, job.job_id);
    return job.data ?? [];
  }

  async balance(): Promise<number> {
    const response = await this.fetchImpl(`${BASE_URL}/balance`, { headers: this.headers() });
    if (!response.ok) throw new MindcaseError("auth", `Mindcase balance check failed with status ${response.status}`, "balance");
    return BalanceSchema.parse(await response.json()).usd_remaining;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { authorization: `Bearer ${this.options.apiKey}`, "content-type": "application/json", ...extra };
  }

  private async start(agent: string, params: Record<string, unknown>, idempotencyKey: string): Promise<Job> {
    return this.request(agent, `${BASE_URL}/data/${agent}/run?wait=true`, {
      method: "POST",
      headers: this.headers({ "idempotency-key": idempotencyKey }),
      body: JSON.stringify({ params }),
    });
  }

  private results(agent: string, jobId: string): Promise<Job> {
    return this.request(agent, `${BASE_URL}/jobs/${jobId}/results`, { headers: this.headers() });
  }

  private async request(agent: string, url: string, init: RequestInit): Promise<Job> {
    let lastStatus = 0;
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      const response = await this.fetchImpl(url, init);
      lastStatus = response.status;

      if (response.ok) {
        const parsed = JobSchema.safeParse(await response.json());
        if (!parsed.success) throw new MindcaseError("failed", `${agent} returned an unexpected response`, agent);
        return parsed.data;
      }
      if (response.status === 402) throw new MindcaseError("balance", "Mindcase balance is too low to run this.", agent);
      if (response.status === 401 || response.status === 403) throw new MindcaseError("auth", "Mindcase rejected the API key.", agent);
      if (response.status === 422) throw new MindcaseError("params", await this.errorMessage(response, `${agent} rejected the parameters`), agent);

      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable) throw new MindcaseError("failed", await this.errorMessage(response, `${agent} failed with status ${response.status}`), agent);
      if (attempt < this.maxAttempts) {
        const retryAfter = Number(response.headers.get("retry-after"));
        await this.sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** (attempt - 1));
      }
    }
    throw new MindcaseError(lastStatus === 429 ? "rate_limited" : "failed", `${agent} kept failing with status ${lastStatus}`, agent);
  }

  private async errorMessage(response: Response, fallback: string): Promise<string> {
    const parsed = ErrorBodySchema.safeParse(await response.json().catch(() => null));
    return parsed.success && parsed.data.error?.message ? `${fallback}: ${parsed.data.error.message}` : fallback;
  }

  private jobError(agent: string, job: Job): MindcaseError {
    if (job.status === "rejected_balance") return new MindcaseError("balance", "Mindcase balance is too low to run this.", agent);
    return new MindcaseError("failed", job.error ?? `${agent} ended as ${job.status}`, agent);
  }
}
