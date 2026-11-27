import { describe, expect, it, vi } from "vitest";
import { GeminiEmbedder, normalize } from "./gemini";

const reply = (vectors: number[][]) => new Response(JSON.stringify({ embeddings: vectors.map((values) => ({ values })) }));

const make = (responses: Response[], dimensions = 2) => {
  const fetchMock = vi.fn().mockImplementation(() => {
    const next = responses.shift();
    if (!next) throw new Error("no more responses");
    return Promise.resolve(next);
  });
  return { embedder: new GeminiEmbedder({ apiKey: "g-secret", dimensions, fetch: fetchMock, sleep: () => Promise.resolve() }), fetchMock };
};

describe("normalize", () => {
  it("scales a vector to unit length and leaves a zero vector alone", () => {
    const [x, y] = normalize([3, 4]);
    expect(Math.hypot(x ?? 0, y ?? 0)).toBeCloseTo(1);
    expect(normalize([0, 0])).toEqual([0, 0]);
  });
});

describe("GeminiEmbedder", () => {
  it("defaults to 384 dimensions and a model name that is distinct from the other embedders", () => {
    const embedder = new GeminiEmbedder({ apiKey: "k" });
    expect(embedder.dimensions).toBe(384);
    expect(embedder.model).toBe("gemini:gemini-embedding-001@384");
  });

  it("sends one batch request with the key in a header and the dimensions, and returns unit vectors in order", async () => {
    const { embedder, fetchMock } = make([reply([[3, 4], [0, 2]])]);
    const out = await embedder.embed(["first", "second"]);

    expect(out).toHaveLength(2);
    expect(out[0]?.[0]).toBeCloseTo(0.6);
    expect(out[1]?.[1]).toBeCloseTo(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents");
    expect(url).not.toContain("g-secret");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("g-secret");
    const body = JSON.parse(init.body as string) as { requests: Record<string, unknown>[] };
    expect(body.requests).toHaveLength(2);
    expect(body.requests[0]).toMatchObject({ model: "models/gemini-embedding-001", outputDimensionality: 2, taskType: "SEMANTIC_SIMILARITY", content: { parts: [{ text: "first" }] } });
  });

  it("splits large inputs into batches of 100 and keeps the order", async () => {
    const texts = Array.from({ length: 250 }, (_, i) => `t${i}`);
    const { embedder, fetchMock } = make([
      reply(Array.from({ length: 100 }, () => [1, 0])),
      reply(Array.from({ length: 100 }, () => [0, 1])),
      reply(Array.from({ length: 50 }, () => [1, 1])),
    ]);
    const out = await embedder.embed(texts);
    expect(out).toHaveLength(250);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(out[0]?.[0]).toBeCloseTo(1);
    expect(out[150]?.[1]).toBeCloseTo(1);
  });

  it("skips the network for empty input", async () => {
    const { embedder, fetchMock } = make([]);
    expect(await embedder.embed([])).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("truncates very long text instead of failing", async () => {
    const { embedder, fetchMock } = make([reply([[1, 0]])]);
    await embedder.embed(["x".repeat(50_000)]);
    const body = JSON.parse(((fetchMock.mock.calls[0] as [string, RequestInit])[1]).body as string) as { requests: { content: { parts: { text: string }[] } }[] };
    expect(body.requests[0]?.content.parts[0]?.text.length).toBeLessThanOrEqual(8000);
  });

  it("retries a 429 and a 503, then succeeds", async () => {
    const { embedder, fetchMock } = make([new Response("{}", { status: 429 }), new Response("{}", { status: 503 }), reply([[1, 0]])]);
    expect(await embedder.embed(["a"])).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("explains a rejected key without leaking it", async () => {
    const { embedder } = make([new Response(JSON.stringify({ error: { message: "API key not valid" } }), { status: 400 })]);
    let message = "";
    try {
      await embedder.embed(["a"]);
    } catch (e) {
      message = e instanceof Error ? e.message : String(e);
    }
    expect(message).toContain("API key not valid");
    expect(message).not.toContain("g-secret");
  });

  it("fails clearly when the API returns the wrong number of vectors or the wrong size", async () => {
    await expect(make([reply([[1, 0]])]).embedder.embed(["a", "b"])).rejects.toThrow(/1 vectors for 2 inputs/);
    const wrongSize = new GeminiEmbedder({ apiKey: "k", dimensions: 3, fetch: () => Promise.resolve(reply([[1, 0]])), sleep: () => Promise.resolve() });
    await expect(wrongSize.embed(["a"])).rejects.toThrow(/returned 2 dimensions, expected 3/);
  });
});
