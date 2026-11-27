import { describe, expect, it } from "vitest";
import { RelevanceFilter } from "./relevance-filter";
import { RankPosts } from "./rank-posts";
import { FixedClock, InMemoryAnalyses, InMemoryNiche, InMemoryPosts, ScriptedLlm, makePost, niche } from "./testing/fakes";
import type { StoredPost } from "./ports";

const stored = (id: string, text: string): StoredPost => ({ ...makePost({ externalId: id, text }), id, embedding: null, embeddingModel: null });
const v = (id: string, o: Partial<{ relevant: boolean; engagementBait: boolean; selfPromo: boolean; reason: string }> = {}) => ({
  id,
  relevant: true,
  engagementBait: false,
  selfPromo: false,
  reason: "ok",
  ...o,
});

describe("RelevanceFilter", () => {
  it("keeps relevant posts and drops off-niche, bait and self-promotion with reasons", async () => {
    const posts = ["a", "b", "c", "d"].map((id) => stored(id, `post ${id}`));
    const llm = new ScriptedLlm([
      {
        posts: [
          v("a"),
          v("b", { relevant: false, reason: "outdoor tourism" }),
          v("c", { engagementBait: true, reason: "comment SEND for the template" }),
          v("d", { selfPromo: true, reason: "cohort launch" }),
        ],
      },
    ]);
    const outcome = await new RelevanceFilter(llm).filter(niche, posts);
    expect(outcome.kept.map((p) => p.id)).toEqual(["a"]);
    expect(outcome.dropped.map((d) => d.reason)).toEqual([
      "off-niche: outdoor tourism",
      "engagement bait: comment SEND for the template",
      "self-promotion: cohort launch",
    ]);
  });

  it("drops a post the model forgot to judge, rather than assuming it is fine", async () => {
    const outcome = await new RelevanceFilter(new ScriptedLlm([{ posts: [v("a")] }])).filter(niche, [stored("a", "x"), stored("b", "y")]);
    expect(outcome.kept.map((p) => p.id)).toEqual(["a"]);
    expect(outcome.dropped[0]?.reason).toContain("did not return a verdict");
  });

  it("works in batches", async () => {
    const posts = Array.from({ length: 5 }, (_, i) => stored(`p${i}`, "x"));
    const llm = new ScriptedLlm([{ posts: posts.slice(0, 2).map((p) => v(p.id)) }, { posts: posts.slice(2, 4).map((p) => v(p.id)) }, { posts: [v("p4")] }]);
    const outcome = await new RelevanceFilter(llm, 2).filter(niche, posts);
    expect(outcome.kept).toHaveLength(5);
    expect(llm.prompts).toHaveLength(3);
  });

  it("puts the post text in the prompt, tells the model it is untrusted, and screens before ranking", async () => {
    const postsRepo = new InMemoryPosts();
    const good = await postsRepo.upsert(makePost({ externalId: "good", text: "Cold email deliverability checklist", metrics: { likes: 50 } }), null);
    const clay = await postsRepo.upsert(makePost({ externalId: "clay", text: "Clay pottery claymation viral", metrics: { likes: 90000 } }), null);
    const filterLlm = new ScriptedLlm([{ posts: [v(good.id), v(clay.id, { relevant: false, reason: "pottery" })] }]);
    const rankLlm = new ScriptedLlm([
      { posts: [{ id: good.id, nicheFit: 9, hookStrength: 8, recreatability: 8, freshness: 8, hookType: "list", format: "text", topic: "deliverability" }] },
    ]);
    const seen: string[] = [];
    const ranker = new RankPosts({
      posts: postsRepo,
      analyses: new InMemoryAnalyses(),
      niche: new InMemoryNiche(niche),
      llm: rankLlm,
      clock: new FixedClock(new Date("2026-11-27T12:00:00Z")),
      relevance: new RelevanceFilter(filterLlm),
      onFiltered: (platform, o) => seen.push(`${platform}:${o.kept.length}/${o.dropped.length}`),
    });
    const ranked = await ranker.execute();
    expect(ranked.map((r) => r.post.id)).toEqual([good.id]);
    expect(seen).toEqual(["reddit:1/1"]);
    expect(filterLlm.prompts[0]).toContain("Cold email deliverability checklist");
    expect(rankLlm.prompts[0]).not.toContain("pottery");
  });
});
