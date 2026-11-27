import { describe, expect, it } from "vitest";
import { GradedRankPosts } from "./graded-rank-posts";
import { NoApprovedNicheError } from "./collect-posts";
import type { PostGrade } from "./post-grader";
import { PostGrader } from "./post-grader";
import { FixedClock, InMemoryAnalyses, InMemoryNiche, InMemoryPosts, ScriptedLlm, makePost, niche } from "./testing/fakes";

const clock = new FixedClock(new Date("2026-11-27T12:00:00Z"));

const grade = (id: string, o: Partial<Omit<PostGrade, "id">> = {}) => ({
  id,
  relevance: 8,
  recreatable: 8,
  quality: 8,
  bait: false,
  selfPromo: false,
  wrongAudience: false,
  hookType: "contrarian",
  format: "text",
  topic: "deliverability",
  mechanism: "Opens with a counterintuitive claim then proves it in three steps.",
  reason: "ok",
  ...o,
});

const setup = async (specs: { key: string; likes: number; author?: string; vector?: number[]; daysAgo?: number; platform?: "x" | "reddit"; comments?: number }[]) => {
  const repo = new InMemoryPosts();
  const stored = new Map<string, string>();
  for (const s of specs) {
    const post = await repo.upsert(
      makePost({
        platform: s.platform ?? "x",
        externalId: s.key,
        authorHandle: s.author ?? `author-${s.key}`,
        text: `A post about cold email, number ${s.key}, with enough text to pass the floor`,
        metrics: { likes: s.likes, ...(s.comments === undefined ? {} : { comments: s.comments }) },
        postedAt: new Date(clock.now().getTime() - (s.daysAgo ?? 2) * 86_400_000),
      }),
      s.vector ? { model: "m", vector: s.vector } : null,
    );
    stored.set(s.key, post.id);
  }
  return { repo, id: (k: string) => stored.get(k) ?? "missing" };
};

const rank = (repo: InMemoryPosts, llm: ScriptedLlm, config = {}, analyses = new InMemoryAnalyses()) => ({
  analyses,
  ranker: new GradedRankPosts({ posts: repo, analyses, niche: new InMemoryNiche(niche), grader: new PostGrader(llm), clock, config: { finalistsPerPlatform: 3, ...config } }),
});

describe("GradedRankPosts", () => {
  it("requires an approved niche", async () => {
    const ranker = new GradedRankPosts({ posts: new InMemoryPosts(), analyses: new InMemoryAnalyses(), niche: new InMemoryNiche(null), grader: new PostGrader(new ScriptedLlm([])), clock });
    await expect(ranker.execute()).rejects.toBeInstanceOf(NoApprovedNicheError);
  });

  it("grades every candidate, so a quiet but excellent post can beat a loud mediocre one", async () => {
    const { repo, id } = await setup([{ key: "loud", likes: 900 }, { key: "quiet", likes: 12 }]);
    const llm = new ScriptedLlm([{ posts: [grade(id("loud"), { relevance: 6, recreatable: 6, quality: 5 }), grade(id("quiet"), { relevance: 10, recreatable: 9, quality: 9 })] }]);
    const { ranker } = rank(repo, llm);
    const ranked = await ranker.execute();
    expect(ranked.map((r) => r.post.id)).toEqual([id("quiet"), id("loud")]);
  });

  it("never picks bait, self-promotion or wrong-audience posts, however much traction they have", async () => {
    const { repo, id } = await setup([{ key: "bait", likes: 5000 }, { key: "promo", likes: 4000 }, { key: "junior", likes: 3000 }, { key: "ok", likes: 20 }]);
    const llm = new ScriptedLlm([
      { posts: [grade(id("bait"), { bait: true }), grade(id("promo"), { selfPromo: true }), grade(id("junior"), { wrongAudience: true }), grade(id("ok"))] },
    ]);
    expect((await rank(repo, llm).ranker.execute()).map((r) => r.post.id)).toEqual([id("ok")]);
  });

  it("requires real relevance and recreatability", async () => {
    const { repo, id } = await setup([{ key: "offtopic", likes: 500 }, { key: "celebrity", likes: 500 }, { key: "fine", likes: 30 }]);
    const llm = new ScriptedLlm([{ posts: [grade(id("offtopic"), { relevance: 3 }), grade(id("celebrity"), { recreatable: 2 }), grade(id("fine"))] }]);
    expect((await rank(repo, llm).ranker.execute()).map((r) => r.post.id)).toEqual([id("fine")]);
  });

  it("penalises sales calls to action in the text, so promotional channels do not win on reach alone", async () => {
    const repo = new InMemoryPosts();
    const plain = await repo.upsert(makePost({ externalId: "plain", authorHandle: "a", text: "Warm new domains for two weeks and cap sends at 30 per inbox before launch.", metrics: { likes: 40 } }), null);
    const salesy = await repo.upsert(makePost({ externalId: "salesy", authorHandle: "b", text: "Warm new domains for two weeks and cap sends. Book an intro call with us. Apply to work with us.", metrics: { likes: 90 } }), null);
    const llm = new ScriptedLlm([{ posts: [grade(plain.id), grade(salesy.id)] }]);
    expect((await rank(repo, llm).ranker.execute()).map((r) => r.post.id)).toEqual([plain.id, salesy.id]);
  });

  it("uses traction as a tie-breaker between equally good posts, without letting it dominate", async () => {
    const { repo, id } = await setup([{ key: "a", likes: 40 }, { key: "b", likes: 400 }, { key: "c", likes: 4000 }]);
    const equal = [grade(id("a")), grade(id("b")), grade(id("c"))];
    const ranked = await rank(repo, new ScriptedLlm([{ posts: equal }])).ranker.execute();
    expect(ranked.map((r) => r.post.id)).toEqual([id("c"), id("b"), id("a")]);

    const better = await rank(repo, new ScriptedLlm([{ posts: [grade(id("a"), { relevance: 10, recreatable: 10, quality: 10 }), grade(id("b")), grade(id("c"))] }])).ranker.execute();
    expect(better[0]?.post.id).toBe(id("a"));
  });

  it("drops posts with no engagement at all and posts older than the window", async () => {
    const { repo, id } = await setup([{ key: "ghost", likes: 0 }, { key: "old", likes: 500, daysAgo: 45 }, { key: "ok", likes: 20 }]);
    const llm = new ScriptedLlm([{ posts: [grade(id("ok"))] }]);
    const { ranker } = rank(repo, llm);
    expect((await ranker.execute()).map((r) => r.post.id)).toEqual([id("ok")]);
    expect(llm.prompts[0]).not.toContain("number ghost");
    expect(llm.prompts[0]).not.toContain("number old");
  });

  it("drops a post the model forgot to grade", async () => {
    const { repo, id } = await setup([{ key: "a", likes: 20 }, { key: "b", likes: 30 }]);
    const llm = new ScriptedLlm([{ posts: [grade(id("a"))] }]);
    expect((await rank(repo, llm).ranker.execute()).map((r) => r.post.id)).toEqual([id("a")]);
  });

  it("gives one finalist per author and removes near-duplicates and look-alikes of the creator's own posts", async () => {
    const { repo, id } = await setup([
      { key: "a1", likes: 90, author: "same", vector: [1, 0] },
      { key: "a2", likes: 80, author: "same", vector: [0, 1] },
      { key: "dup", likes: 70, vector: [0.99, 0.01] },
      { key: "mine", likes: 60, vector: [0.2, 0.9] },
      { key: "fresh", likes: 50, vector: [0.5, 0.5] },
    ]);
    await repo.upsert(makePost({ source: "own", externalId: "own1", text: "my own post" }), { model: "m", vector: [0, 1] });
    const llm = new ScriptedLlm([{ posts: ["a1", "a2", "dup", "mine", "fresh"].map((k) => grade(id(k))) }]);
    const ranked = await rank(repo, llm, { similarityThreshold: 0.9 }).ranker.execute();
    const ids = ranked.map((r) => r.post.id);
    expect(ids).toContain(id("a1"));
    expect(ids).not.toContain(id("a2"));
    expect(ids).not.toContain(id("dup"));
    expect(ids).not.toContain(id("mine"));
    expect(ids).toContain(id("fresh"));
  });

  it("saves the analysis, including why the post worked, and returns the grade with each candidate", async () => {
    const { repo, id } = await setup([{ key: "a", likes: 20 }]);
    const { ranker, analyses } = rank(repo, new ScriptedLlm([{ posts: [grade(id("a"))] }]));
    const [first] = await ranker.execute();
    expect(analyses.saved[0]).toMatchObject({ postId: id("a"), hookType: "contrarian", topic: "deliverability", mechanism: "Opens with a counterintuitive claim then proves it in three steps." });
    expect(first?.grade?.relevance).toBe(8);
  });

  it("ranks each platform separately and can be limited to some", async () => {
    const { repo, id } = await setup([{ key: "x1", likes: 20, platform: "x" }, { key: "r1", likes: 20, platform: "reddit" }]);
    const llm = new ScriptedLlm([{ posts: [grade(id("x1"))] }]);
    const ranked = await rank(repo, llm).ranker.execute(["x"]);
    expect(ranked.map((r) => r.post.platform)).toEqual(["x"]);
    expect(llm.prompts).toHaveLength(1);
  });

  it("grades in batches", async () => {
    const { repo, id } = await setup(Array.from({ length: 5 }, (_, i) => ({ key: `p${i}`, likes: 10 + i })));
    const llm = new ScriptedLlm([0, 2, 4].map((s) => ({ posts: [`p${s}`, `p${s + 1}`].filter((k) => k !== "p5").map((k) => grade(id(k))) })));
    const analyses = new InMemoryAnalyses();
    const ranker = new GradedRankPosts({ posts: repo, analyses, niche: new InMemoryNiche(niche), grader: new PostGrader(llm, 2, 1), clock });
    await ranker.execute();
    expect(llm.prompts).toHaveLength(3);
  });
});
