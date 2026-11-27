import type { Embedder } from "@planner/application";
import type { Env } from "../config/env";
import { GeminiEmbedder } from "./gemini";
import { LocalEmbedder } from "./local";
import { OpenAiEmbedder } from "./openai";

export const createEmbedder = (
  env: Pick<Env, "EMBEDDING_PROVIDER" | "OPENAI_API_KEY" | "GOOGLE_GENERATIVE_AI_API_KEY">,
): Embedder => {
  switch (env.EMBEDDING_PROVIDER) {
    case "openai":
      if (!env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is required for the openai embedder");
      return new OpenAiEmbedder({ apiKey: env.OPENAI_API_KEY });
    case "gemini":
      return new GeminiEmbedder({ apiKey: env.GOOGLE_GENERATIVE_AI_API_KEY });
    case "local":
      return new LocalEmbedder();
  }
};
