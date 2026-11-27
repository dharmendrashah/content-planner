import type { Embedder } from "@planner/application";

export type FeatureExtractor = (
  texts: string[],
  options: { pooling: "mean"; normalize: boolean },
) => Promise<{ tolist(): number[][] }>;

export type ExtractorLoader = () => Promise<FeatureExtractor>;

const defaultLoader: ExtractorLoader = async () => {
  const { env, pipeline } = await import("@huggingface/transformers");
  const cacheDir = process.env["MODEL_CACHE_DIR"];
  if (cacheDir) env.cacheDir = cacheDir;
  const extractor = await pipeline("feature-extraction", "Xenova/bge-small-en-v1.5");
  return (texts, options) => extractor(texts, options);
};

export class LocalEmbedder implements Embedder {
  readonly model = "local:bge-small-en-v1.5";
  readonly dimensions = 384;
  readonly duplicateThreshold = 0.69;
  private extractor: Promise<FeatureExtractor> | null = null;

  constructor(private readonly load: ExtractorLoader = defaultLoader) {}

  async embed(texts: readonly string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    this.extractor ??= this.load();
    const extract = await this.extractor;
    const output = await extract([...texts], { pooling: "mean", normalize: true });
    return output.tolist();
  }
}
