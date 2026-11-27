import { describe, expect, it } from "vitest";
import { RankPosts } from "./rank-posts";
import { NoApprovedNicheError } from "./collect-posts";
import {
  FixedClock,
  InMemoryAnalyses,
  InMemoryNiche,
  InMemoryPosts,
  ScriptedLlm,
  makePost,
  niche,
} from "./testing/fakes";

const clock = new FixedClock(new Date("2026-11-27T12:00:00Z"));

const judged = (id: string, quality: number) => ({
  id,
  nicheFit: quality,
  hookStrength: quality,
  recreatability: quality,
  freshness: quality,
  hookType: "contrarian",
  format: "text",
  topic: "shipping",
});

const seed = async (posts: InMemoryPosts) => {
  const a = await posts.upsert(makePost({ externalId: "a", authorHandle: "alice", metrics: { likes: 500 } }), { model: "m", vector: [1, 0] });
  const b = await posts.upsert(makePost({ externalId: "b", authorHandle: "bob", metrics: { likes: 480 } }), { model: "m", vector: [0.99, 0.05] });
  const c = await posts.upsert(makePost({ externalId: "c", authorHandle: "carol", metrics: { likes: 300 } }), { model: "m", vector: [0, 1] });
  return { a, b, c };
};

describe("RankPosts", () => {
  it("refuses to run without a niche", async () => {
    const useCase = new RankPosts({
      posts: new InMemoryPosts(),
      analyses: new InMemoryAnalyses(),
      niche: new InMemoryNiche(null),
      llm: new ScriptedLlm([]),
      clock,
    });
    await expect(useCase.execute()).rejects.toBeInstanceOf(NoApprovedNicheError);
  });

  it("drops near-duplicates and orders by blended score", async () => {
    const posts = new InMemoryPosts();
    const { a, b, c } = await seed(posts);
    const analyses = new InMemoryAnalyses();
    const llm = new ScriptedLlm([{ posts: [judged(a.id, 9), judged(b.id, 8), judged(c.id, 7)] }]);
    const useCase = new RankPosts({ posts, analyses, niche: new InMemoryNiche(niche), llm, clock });

    const ranked = await useCase.execute();

    expect(ranked.map((r) => r.post.id)).toEqual([a.id, c.id]);
    expect(analyses.saved).toHaveLength(3);
  });

  it("drops candidates too similar to the creator's own recent posts", async () => {
    const posts = new InMemoryPosts();
    const { a, c } = await seed(posts);
    await posts.upsert(makePost({ source: "own", externalId: "mine", text: "mine" }), { model: "m", vector: [1, 0] });
    const llm = new ScriptedLlm([{ posts: [judged(a.id, 9), judged(c.id, 6)] }]);
    const useCase = new RankPosts({ posts, analyses: new InMemoryAnalyses(), niche: new InMemoryNiche(niche), llm, clock });

    const ranked = await useCase.execute();

    expect(ranked.map((r) => r.post.id)).toEqual([c.id]);
  });

  it("gives one finalist slot per author", async () => {
    const posts = new InMemoryPosts();
    const first = await posts.upsert(makePost({ externalId: "x1", authorHandle: "same", metrics: { likes: 500 } }), { model: "m", vector: [1, 0] });
    const second = await posts.upsert(makePost({ externalId: "x2", authorHandle: "same", metrics: { likes: 450 } }), { model: "m", vector: [0, 1] });
    const other = await posts.upsert(makePost({ externalId: "x3", authorHandle: "other", metrics: { likes: 300 } }), { model: "m", vector: [0.5, 0.5] });
    const llm = new ScriptedLlm([{ posts: [judged(first.id, 9), judged(second.id, 8.5), judged(other.id, 7)] }]);
    const ranked = await new RankPosts({ posts, analyses: new InMemoryAnalyses(), niche: new InMemoryNiche(niche), llm, clock }).execute();
    expect(ranked.map((r) => r.post.id)).toEqual([first.id, other.id]);
  });

  it("ignores posts the model did not score", async () => {
    const posts = new InMemoryPosts();
    const { a } = await seed(posts);
    const llm = new ScriptedLlm([{ posts: [judged(a.id, 5)] }]);
    const useCase = new RankPosts({ posts, analyses: new InMemoryAnalyses(), niche: new InMemoryNiche(niche), llm, clock });
    expect((await useCase.execute()).map((r) => r.post.id)).toEqual([a.id]);
  });

  it("limits to the requested platforms", async () => {
    const posts = new InMemoryPosts();
    await seed(posts);
    const x = await posts.upsert(makePost({ platform: "x", externalId: "x1", metrics: { likes: 900 } }), null);
    const llm = new ScriptedLlm([{ posts: [judged(x.id, 8)] }]);
    const useCase = new RankPosts({ posts, analyses: new InMemoryAnalyses(), niche: new InMemoryNiche(niche), llm, clock });
    const ranked = await useCase.execute(["x"]);
    expect(ranked.map((r) => r.post.id)).toEqual([x.id]);
  });
});
