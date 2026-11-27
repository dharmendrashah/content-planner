import { describe, expect, it } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import { GeminiLlmClient, LlmOutputError } from "./gemini";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

const textResult = (text: string) => ({
  content: [{ type: "text" as const, text }],
  finishReason: { unified: "stop" as const, raw: undefined },
  usage,
  warnings: [],
});

const schema = z.object({ answer: z.string() });

describe("GeminiLlmClient", () => {
  it("returns schema-valid output", async () => {
    const model = new MockLanguageModelV4({ doGenerate: () => Promise.resolve(textResult('{"answer":"yes"}')) });
    const result = await new GeminiLlmClient(model).generateObject({ schema, system: "s", prompt: "p" });
    expect(result).toEqual({ answer: "yes" });
  });

  it("retries once after invalid output, then succeeds", async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [textResult("not json"), textResult('{"answer":"ok"}')],
    });
    const result = await new GeminiLlmClient(model).generateObject({ schema, system: "s", prompt: "p" });
    expect(result.answer).toBe("ok");
    expect(model.doGenerateCalls).toHaveLength(2);
  });

  it("throws LlmOutputError when every attempt is invalid", async () => {
    const model = new MockLanguageModelV4({ doGenerate: () => Promise.resolve(textResult('{"wrong":1}')) });
    await expect(new GeminiLlmClient(model).generateObject({ schema, system: "s", prompt: "p" })).rejects.toBeInstanceOf(
      LlmOutputError,
    );
  });
});
