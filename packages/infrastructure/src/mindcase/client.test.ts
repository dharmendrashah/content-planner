import { describe, expect, it, vi } from "vitest";
import { MindcaseClient, MindcaseError } from "./client";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const make = (responses: Response[]) => {
  const fetchMock = vi.fn().mockImplementation(() => {
    const next = responses.shift();
    if (!next) throw new Error("no more responses");
    return Promise.resolve(next);
  });
  const sleep = vi.fn().mockResolvedValue(undefined);
  return { client: new MindcaseClient({ apiKey: "mk_secret", fetch: fetchMock, sleep, pollMs: 1 }), fetchMock, sleep };
};

describe("MindcaseClient.run", () => {
  it("posts params with wait=true, an auth header and an idempotency key, and returns the rows", async () => {
    const { client, fetchMock } = make([json({ job_id: "j1", status: "completed", data: [{ a: 1 }, { a: 2 }] })]);
    const rows = await client.run("linkedin/posts", { queries: "cold email", maxResults: 5 });

    expect(rows).toEqual([{ a: 1 }, { a: 2 }]);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.mindcase.co/v1/data/linkedin/posts/run?wait=true");
    expect(JSON.parse(init.body as string)).toEqual({ params: { queries: "cold email", maxResults: 5 } });
    const headers = init.headers as Record<string, string>;
    expect(headers["authorization"]).toBe("Bearer mk_secret");
    expect(headers["idempotency-key"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("polls when the job is still running", async () => {
    const { client, fetchMock, sleep } = make([
      json({ job_id: "j2", status: "running" }),
      json({ job_id: "j2", status: "running" }),
      json({ job_id: "j2", status: "completed", data: [{ ok: true }] }),
    ]);
    expect(await client.run("x/y", {})).toEqual([{ ok: true }]);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("https://api.mindcase.co/v1/jobs/j2/results");
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("keeps polling with the id from the start response, because poll responses carry no job_id", async () => {
    const { client, fetchMock } = make([
      json({ job_id: "j9", status: "running" }),
      json({ status: "running", message: "Job is running.", row_count: 15 }),
      json({ status: "running", row_count: 40 }),
      json({ status: "completed", data: [{ ok: 1 }] }),
    ]);
    expect(await client.run("threads/posts", {})).toEqual([{ ok: 1 }]);
    const polled = fetchMock.mock.calls.slice(1).map((c: unknown[]) => c[0] as string);
    expect(polled).toEqual(Array(3).fill("https://api.mindcase.co/v1/jobs/j9/results"));
  });

  it("re-reads the full result when the inline rows are truncated", async () => {
    const { client } = make([
      json({ job_id: "j3", status: "completed", truncated: true, data: [{ i: 1 }] }),
      json({ job_id: "j3", status: "completed", data: [{ i: 1 }, { i: 2 }, { i: 3 }] }),
    ]);
    expect(await client.run("x/y", {})).toHaveLength(3);
  });

  it("throws a failed job's own error message", async () => {
    const { client } = make([json({ job_id: "j4", status: "failed", error: "target blocked", error_code: "upstream" })]);
    await expect(client.run("x/y", {})).rejects.toThrow("target blocked");
  });

  it("maps 402 and rejected_balance to a balance error", async () => {
    const a = make([json({ error: { code: "insufficient_balance" } }, 402)]);
    await expect(a.client.run("x/y", {})).rejects.toMatchObject({ kind: "balance" });
    const b = make([json({ job_id: "j", status: "rejected_balance" })]);
    await expect(b.client.run("x/y", {})).rejects.toMatchObject({ kind: "balance" });
  });

  it("maps 422 to a params error with the API's message and does not retry", async () => {
    const { client, fetchMock } = make([json({ error: { code: "invalid_params", message: "unknown key: foo" } }, 422)]);
    await expect(client.run("x/y", { foo: 1 })).rejects.toThrow("unknown key: foo");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a 429 and a 500 with the same idempotency key, then succeeds", async () => {
    const { client, fetchMock, sleep } = make([
      json({}, 429, { "retry-after": "3" }),
      json({}, 500),
      json({ job_id: "j5", status: "completed", data: [1] }),
    ]);
    expect(await client.run("x/y", {})).toEqual([1]);
    const keys = fetchMock.mock.calls.map((c) => ((c[1] as RequestInit).headers as Record<string, string>)["idempotency-key"]);
    expect(new Set(keys).size).toBe(1);
    expect(sleep).toHaveBeenNthCalledWith(1, 3000);
    expect(sleep).toHaveBeenNthCalledWith(2, 2000);
  });

  it("gives up with a rate_limited error after the attempts run out", async () => {
    const { client } = make([json({}, 429), json({}, 429), json({}, 429)]);
    await expect(client.run("x/y", {})).rejects.toMatchObject({ kind: "rate_limited" });
  });

  it("never puts the API key in an error", async () => {
    const { client } = make([json({}, 401)]);
    const error = await client.run("x/y", {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MindcaseError);
    expect((error as Error).message).not.toContain("mk_secret");
  });
});

describe("MindcaseClient.balance", () => {
  it("returns the remaining dollars", async () => {
    const { client } = make([json({ usd_remaining: 6.568 })]);
    expect(await client.balance()).toBe(6.568);
  });
});
