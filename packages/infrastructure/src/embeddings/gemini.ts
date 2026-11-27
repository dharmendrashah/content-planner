import { z } from "zod";
import type { Embedder } from "@planner/application";

const MODEL = "gemini-embedding-001";
const BASE = "https://generativelanguage.googleapis.com/v1beta";
const MAX_BATCH = 100;
const MAX_CHARS = 8000;
const MAX_ATTEMPTS = 4;

const ResponseSchema = z.object({ embeddings: z.array(z.object({ values: z.array(z.number()) })) });
const ErrorSchema = z.object({ error: z.object({ message: z.string().optional() }).optional() });

export interface GeminiEmbedderOptions {
  readonly apiKey: string;
  readonly dimensions?: number;
  readonly fetch?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<void>;
}

/** Gemini returns shortened vectors that are not unit length, so scale them. */
export const normalize = (vector: readonly number[]): number[] => {
  const norm = Math.hypot(...vector);
  return norm === 0 ? [...vector] : vector.map((v) => v / norm);
};

export class GeminiEmbedder implements Embedder {
  readonly dimensions: number;
  readonly model: string;
  readonly duplicateThreshold = 0.84;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: GeminiEmbedderOptions) {
    this.apiKey = options.apiKey;
    this.dimensions = options.dimensions ?? 384;
    this.fetchImpl = options.fetch ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.model = `gemini:${MODEL}@${this.dimensions}`;
  }

  async embed(texts: readonly string[]): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += MAX_BATCH) {
      out.push(...(await this.batch(texts.slice(i, i + MAX_BATCH))));
    }
    return out;
  }

  private async batch(texts: readonly string[]): Promise<number[][]> {
    const body = JSON.stringify({
      requests: texts.map((text) => ({
        model: `models/${MODEL}`,
        content: { parts: [{ text: text.slice(0, MAX_CHARS) }] },
        taskType: "SEMANTIC_SIMILARITY",
        outputDimensionality: this.dimensions,
      })),
    });

    let status = 0;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const response = await this.fetchImpl(`${BASE}/models/${MODEL}:batchEmbedContents`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
        body,
      });
      status = response.status;

      if (response.ok) return this.parse(await response.json(), texts.length);
      if (status !== 429 && status < 500) {
        const parsed = ErrorSchema.safeParse(await response.json().catch(() => null));
        throw new Error(`Gemini embeddings failed with status ${status}: ${parsed.success ? (parsed.data.error?.message ?? "no message") : "no message"}`);
      }
      if (attempt < MAX_ATTEMPTS) await this.sleep(1000 * 2 ** (attempt - 1));
    }
    throw new Error(`Gemini embeddings kept failing with status ${status}`);
  }

  private parse(payload: unknown, expected: number): number[][] {
    const parsed = ResponseSchema.safeParse(payload);
    if (!parsed.success) throw new Error("Gemini embeddings returned an unexpected response");
    const vectors = parsed.data.embeddings.map((e) => e.values);
    if (vectors.length !== expected) throw new Error(`Gemini returned ${vectors.length} vectors for ${expected} inputs`);
    for (const v of vectors) {
      if (v.length !== this.dimensions) throw new Error(`Gemini returned ${v.length} dimensions, expected ${this.dimensions}`);
    }
    return vectors.map(normalize);
  }
}
