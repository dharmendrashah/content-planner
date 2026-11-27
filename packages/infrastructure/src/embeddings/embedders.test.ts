import { describe, expect, it, vi } from "vitest";
import { createEmbedder } from "./factory";
import { LocalEmbedder } from "./local";
import { OpenAiEmbedder } from "./openai";

describe("createEmbedder", () => {
  it("returns the local embedder by default and the openai one when configured", () => {
    expect(createEmbedder({ EMBEDDING_PROVIDER: "local" })).toBeInstanceOf(LocalEmbedder);
    expect(createEmbedder({ EMBEDDING_PROVIDER: "openai", OPENAI_API_KEY: "sk" })).toBeInstanceOf(OpenAiEmbedder);
  });
  it("both report 384 dimensions and distinct model names", () => {
    const local = new LocalEmbedder();
    const remote = new OpenAiEmbedder({ apiKey: "sk" });
    expect(local.dimensions).toBe(384);
    expect(remote.dimensions).toBe(384);
    expect(local.model).not.toBe(remote.model);
  });
});

describe("OpenAiEmbedder", () => {
  it("asks for 384 dimensions and returns vectors in input order", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            { index: 1, embedding: [0, 1] },
            { index: 0, embedding: [1, 0] },
          ],
        }),
      ),
    );
    const embedder = new OpenAiEmbedder({ apiKey: "sk", fetch: fetchMock });
    const result = await embedder.embed(["a", "b"]);
    expect(result).toEqual([[1, 0], [0, 1]]);
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(init.body as string)).toMatchObject({ model: "text-embedding-3-small", dimensions: 384, input: ["a", "b"] });
    expect((init.headers as Record<string, string>)["authorization"]).toBe("Bearer sk");
  });

  it("throws a clear error on a non-200 response", async () => {
    const embedder = new OpenAiEmbedder({ apiKey: "sk", fetch: vi.fn().mockResolvedValue(new Response("nope", { status: 401 })) });
    await expect(embedder.embed(["a"])).rejects.toThrow("status 401");
  });

  it("skips the network for empty input", async () => {
    const fetchMock = vi.fn();
    await new OpenAiEmbedder({ apiKey: "sk", fetch: fetchMock }).embed([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("LocalEmbedder", () => {
  it("loads the model once and uses mean pooling with normalisation", async () => {
    const extract = vi.fn().mockResolvedValue({ tolist: () => [[0.1, 0.2]] });
    const load = vi.fn().mockResolvedValue(extract);
    const embedder = new LocalEmbedder(load);
    await embedder.embed(["a"]);
    await embedder.embed(["b"]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(extract).toHaveBeenLastCalledWith(["b"], { pooling: "mean", normalize: true });
  });
});
