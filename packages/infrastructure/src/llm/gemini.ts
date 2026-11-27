import { google } from "@ai-sdk/google";
import { Output, generateText, type LanguageModel } from "ai";
import type { GenerateObjectOptions, LlmClient } from "@planner/application";

export class LlmOutputError extends Error {
  constructor(message: string, options?: { cause: unknown }) {
    super(message, options);
    this.name = "LlmOutputError";
  }
}

export class GeminiLlmClient implements LlmClient {
  constructor(
    private readonly model: LanguageModel,
    private readonly attempts = 2,
  ) {}

  async generateObject<T>({ schema, system, prompt }: GenerateObjectOptions<T>): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < this.attempts; attempt++) {
      try {
        const { output } = await generateText({
          model: this.model,
          instructions: system,
          prompt,
          temperature: 0.2,
          output: Output.object({ schema }),
        });
        return output;
      } catch (error) {
        lastError = error;
      }
    }
    throw new LlmOutputError("The model did not return valid structured output.", { cause: lastError });
  }
}

export const createGeminiClient = (modelId: string): GeminiLlmClient => new GeminiLlmClient(google(modelId));
