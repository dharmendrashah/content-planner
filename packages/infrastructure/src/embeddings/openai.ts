import { z } from "zod";
import type { Embedder } from "@planner/application";

const ResponseSchema = z.object({ data: z.array(z.object({ index: z.number(), embedding: z.array(z.number()) })) });

export interface OpenAiEmbedderOptions {
  readonly apiKey: string;
  readonly dimensions?: number;
  readonly fetch?: typeof fetch;
}

export class OpenAiEmbedder implements Embedder {
  readonly dimensions: number;
  readonly model: string;
  // Not calibrated: no OpenAI key was available to measure it. Run live:embeddings before trusting it.
  readonly duplicateThreshold = 0.9;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: OpenAiEmbedderOptions) {
    this.apiKey = options.apiKey;
    this.dimensions = options.dimensions ?? 384;
    this.fetchImpl = options.fetch ?? fetch;
    this.model = `openai:text-embedding-3-small@${this.dimensions}`;
  }

  async embed(texts: readonly string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const response = await this.fetchImpl("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ model: "text-embedding-3-small", input: texts, dimensions: this.dimensions }),
    });
    if (!response.ok) throw new Error(`OpenAI embeddings failed with status ${response.status}`);
    const parsed = ResponseSchema.parse(await response.json());
    return [...parsed.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
  }
}
