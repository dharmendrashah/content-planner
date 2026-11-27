import { type NicheProfile, NicheProfileSchema, type Platform } from "@planner/domain";
import type { LlmClient } from "./ports";
import { NICHE_SYSTEM, nichePrompt } from "./prompts";

export interface ExpandNicheInput {
  readonly description: string;
  readonly seedAccounts: readonly { platform: Platform; handle: string }[];
}

export class ExpandNiche {
  constructor(private readonly llm: LlmClient) {}

  async execute(input: ExpandNicheInput): Promise<NicheProfile> {
    const profile = await this.llm.generateObject({
      schema: NicheProfileSchema,
      system: NICHE_SYSTEM,
      prompt: nichePrompt(input),
    });
    return { ...profile, description: input.description, seedAccounts: [...input.seedAccounts] };
  }
}
