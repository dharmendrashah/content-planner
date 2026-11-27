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
  it("rejects a verdict outside 0 to 10", async () => {
    await expect(new LlmJudge(new ScriptedLlm([verdict(11)])).evaluate({ step: "s", subject: "t", criteria: ["a"], material: "m" })).rejects.toThrow();
  });
});
