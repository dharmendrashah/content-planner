import type { Embedder } from "@planner/application";
import type { Env } from "../config/env";
import { LocalEmbedder } from "./local";
import { OpenAiEmbedder } from "./openai";

export const createEmbedder = (env: Pick<Env, "EMBEDDING_PROVIDER" | "OPENAI_API_KEY">): Embedder => {
  if (env.EMBEDDING_PROVIDER === "openai") {
    if (!env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is required for the openai embedder");
    return new OpenAiEmbedder({ apiKey: env.OPENAI_API_KEY });
  }
  return new LocalEmbedder();
};
