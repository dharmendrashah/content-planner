import { describe, expect, it } from "vitest";
import { ExpandNiche } from "./expand-niche";
import { ScriptedLlm } from "./testing/fakes";

describe("ExpandNiche", () => {
  it("returns an LLM-expanded profile but keeps the user's own description and seeds", async () => {
    const llm = new ScriptedLlm([
      {
        description: "model rewrote this",
        keywords: ["ai agents", "solo founder"],
        hashtags: ["buildinpublic"],
        subreddits: ["SaaS"],
        seedAccounts: [],
        audience: "solo founders",
        voiceNotes: "plain",
      },
    ]);
    const profile = await new ExpandNiche(llm).execute({
      description: "AI tooling for solo founders",
      seedAccounts: [{ platform: "x", handle: "levelsio" }],
    });
    expect(profile.description).toBe("AI tooling for solo founders");
    expect(profile.seedAccounts).toEqual([{ platform: "x", handle: "levelsio" }]);
    expect(profile.keywords).toContain("ai agents");
    expect(llm.prompts[0]).toContain("x:levelsio");
  });
});
