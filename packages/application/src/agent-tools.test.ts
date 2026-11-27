import { describe, expect, it } from "vitest";
import { AgentTools } from "./agent-tools";
import { FakeEmbedder, FixedClock, InMemoryLearning, InMemoryPlaybooks, InMemoryPosts, makePost } from "./testing/fakes";

const setup = async () => {
  const posts = new InMemoryPosts();
  const embedder = new FakeEmbedder();
  await posts.upsert(makePost({ externalId: "a", text: "aaaa", metrics: { likes: 500 } }), { model: "fake-model", vector: [4, 1] });
  await posts.upsert(makePost({ externalId: "b", text: "bb", metrics: { likes: 20 } }), { model: "fake-model", vector: [1, 5] });
  await posts.upsert(makePost({ externalId: "c", platform: "x", text: "cc", metrics: { likes: 90 } }), { model: "other-model", vector: [4, 1] });
  const tools = new AgentTools({
    posts,
    learning: new InMemoryLearning(),
    playbooks: new InMemoryPlaybooks({ id: "p", content: "Rule one." }),
    embedder,
    clock: new FixedClock(new Date("2026-11-27T12:00:00Z")),
  });
  return { tools };
};

describe("AgentTools", () => {
  it("finds similar posts only within the same embedding model", async () => {
    const { tools } = await setup();
    const found = await tools.findSimilarPosts({ text: "dddd", limit: 5 });
    expect(found.map((p) => p.author)).toEqual(["someone", "someone"]);
    expect(found).toHaveLength(2);
  });

  it("returns trending posts for one platform with engagement scores", async () => {
    const { tools } = await setup();
    const trending = await tools.getTrending({ platform: "reddit" });
    expect(trending[0]?.engagement).toBeGreaterThan(trending[1]?.engagement ?? 0);
    expect(trending.every((p) => p.platform === "reddit")).toBe(true);
  });

  it("returns the playbook text", async () => {
    const { tools } = await setup();
    expect(await tools.getPlaybook()).toBe("Rule one.");
  });
});
