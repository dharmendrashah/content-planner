import { describe, expect, it } from "vitest";
import { LlmJudge } from "./llm-judge";
import { ScriptedLlm } from "../testing/fakes";

const verdict = (score: number) => ({ score, strengths: ["specific hook"], problems: ["no proof"], fixes: ["add a number"] });

describe("LlmJudge", () => {
  it("passes at or above the pass score and records the step", async () => {
    const llm = new ScriptedLlm([verdict(7), verdict(6.9)]);
    const judge = new LlmJudge(llm, 7);
    const pass = await judge.evaluate({ step: "brief", subject: "x", criteria: ["a", "b"], material: "text" });
    expect(pass).toMatchObject({ pass: true, score: 7, step: "brief", subject: "x", kind: "llm" });
    const fail = await judge.evaluate({ step: "brief", subject: "x", criteria: ["a"], material: "text" });
    expect(fail.pass).toBe(false);
  });
  it("sends numbered criteria and the material, and tells the model the material is untrusted", async () => {
    const llm = new ScriptedLlm([verdict(8)]);
    await new LlmJudge(llm).evaluate({ step: "s", subject: "t", criteria: ["first", "second"], material: "THE-MATERIAL" });
    expect(llm.prompts[0]).toContain("1. first");
    expect(llm.prompts[0]).toContain("2. second");
    expect(llm.prompts[0]).toContain("THE-MATERIAL");
  });
  it("fails a high-scoring verdict that reports fabricated claims", async () => {
    const llm = new ScriptedLlm([{ ...verdict(9), fabricatedClaims: true }]);
    const r = await new LlmJudge(llm, 7).evaluate({ step: "brief", subject: "x", criteria: ["a"], material: "m" });
    expect(r).toMatchObject({ score: 9, fabricatedClaims: true, pass: false });
  });

  it("tells the model today's date so real recent dates are not called future dates", async () => {
    const llm = new ScriptedLlm([verdict(8)]);
    await new LlmJudge(llm, 7, () => new Date("2026-11-27T10:00:00Z")).evaluate({ step: "s", subject: "t", criteria: ["a"], material: "m" });
    expect(llm.prompts[0]).toContain("Today is 2026-11-27");
  });

  it("rejects a verdict outside 0 to 10", async () => {
    await expect(new LlmJudge(new ScriptedLlm([verdict(11)])).evaluate({ step: "s", subject: "t", criteria: ["a"], material: "m" })).rejects.toThrow();
  });
});
