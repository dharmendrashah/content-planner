import { describe, expect, it } from "vitest";
import type { OutcomeRow } from "@planner/domain";
import { UpdatePlaybook } from "./update-playbook";
import { FixedClock, InMemoryLearning, InMemoryPlaybooks, ScriptedLlm } from "./testing/fakes";

const row = (taskId: string, lift: number, hookType = "contrarian"): OutcomeRow => ({
  taskId,
  platform: "linkedin",
  format: "text_post",
  hookType,
  topic: "t",
  lift,
});

const clock = new FixedClock(new Date("2026-11-27T12:00:00Z"));

describe("UpdatePlaybook", () => {
  it("does nothing when there is too little data", async () => {
    const learning = new InMemoryLearning([row("a", 1)]);
    const playbooks = new InMemoryPlaybooks();
    const result = await new UpdatePlaybook({ learning, playbooks, llm: new ScriptedLlm([]), clock }).execute();
    expect(result).toBeNull();
    expect(playbooks.created).toHaveLength(0);
  });

  it("writes a new active playbook, labelling thin evidence as a hypothesis", async () => {
    const learning = new InMemoryLearning([row("a", 1.5), row("b", 1.2), row("c", 1.8), row("d", -0.5, "listicle")]);
    const playbooks = new InMemoryPlaybooks();
    const llm = new ScriptedLlm([
      {
        rules: [
          { rule: "Contrarian hooks beat listicles on LinkedIn.", evidenceTaskIds: ["a", "b", "c", "d"] },
          { rule: "Listicles may underperform.", evidenceTaskIds: ["d"] },
        ],
      },
    ]);

    const created = await new UpdatePlaybook({ learning, playbooks, llm, clock }).execute();

    expect(created?.content).toContain("Contrarian hooks beat listicles on LinkedIn. (supported; evidence: a, b, c, d)");
    expect(created?.content).toContain("Listicles may underperform. (hypothesis; evidence: d)");
    expect(playbooks.created[0]?.range).toBe("2026-09-28..2026-11-27");
    expect(learning.learned).toEqual(["a", "b", "c", "d"]);
  });

  it("drops rules whose evidence is invented, and writes nothing if none survive", async () => {
    const learning = new InMemoryLearning([row("a", 1), row("b", 1), row("c", 1)]);
    const playbooks = new InMemoryPlaybooks();
    const llm = new ScriptedLlm([{ rules: [{ rule: "Made up.", evidenceTaskIds: ["zzz"] }, { rule: "No evidence.", evidenceTaskIds: [] }] }]);
    const result = await new UpdatePlaybook({ learning, playbooks, llm, clock }).execute();
    expect(result).toBeNull();
    expect(learning.learned).toEqual([]);
  });

  it("shows the model the current playbook and grouped outcomes", async () => {
    const learning = new InMemoryLearning([row("a", 1), row("b", 1), row("c", 1)]);
    const playbooks = new InMemoryPlaybooks({ id: "pb", content: "Old rule." });
    const llm = new ScriptedLlm([{ rules: [{ rule: "Keep it.", evidenceTaskIds: ["a"] }] }]);
    await new UpdatePlaybook({ learning, playbooks, llm, clock }).execute();
    expect(llm.prompts[0]).toContain("Old rule.");
    expect(llm.prompts[0]).toContain("linkedin / text_post / contrarian: 3 posts");
  });
});
