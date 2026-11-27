import { describe, expect, it } from "vitest";
import { CollectPosts, NoApprovedNicheError } from "./collect-posts";
import {
  FakeEmbedder,
  FixedClock,
  InMemoryNiche,
  InMemoryPosts,
  InMemoryRuns,
  InMemorySnapshots,
  ScriptedCollector,
  makePost,
  niche,
} from "./testing/fakes";

const setup = (collectors: ScriptedCollector[], approved = true) => {
  const posts = new InMemoryPosts();
  const snapshots = new InMemorySnapshots();
  const runs = new InMemoryRuns();
  const embedder = new FakeEmbedder();
  const useCase = new CollectPosts({
    collectors,
    posts,
    snapshots,
    runs,
    niche: new InMemoryNiche(approved ? niche : null),
    embedder,
    clock: new FixedClock(new Date("2026-11-27T12:00:00Z")),
  });
  return { useCase, posts, snapshots, runs, embedder };
};

describe("CollectPosts", () => {
  it("refuses to run without an approved niche", async () => {
    const { useCase } = setup([], false);
    await expect(useCase.execute()).rejects.toBeInstanceOf(NoApprovedNicheError);
  });

  it("stores posts with embeddings and a metric snapshot, and records a run", async () => {
    const reddit = new ScriptedCollector("reddit", {
      status: "ok",
      posts: [makePost({ externalId: "a" }), makePost({ externalId: "b" })],
      invalidCount: 1,
    });
    const { useCase, posts, snapshots, runs, embedder } = setup([reddit]);

    const result = await useCase.execute();

    expect(posts.items.size).toBe(2);
    expect([...posts.items.values()].every((p) => p.embeddingModel === "fake-model")).toBe(true);
    expect(snapshots.rows).toHaveLength(2);
    expect(embedder.calls).toHaveLength(1);
    expect(runs.runs[0]).toMatchObject({ platform: "reddit", status: "ok", itemCount: 2, invalidCount: 1 });
    expect(result).toHaveLength(1);
  });

  it("keeps going when one collector throws", async () => {
    const broken = new ScriptedCollector("x", new Error("boom"));
    const reddit = new ScriptedCollector("reddit", { status: "ok", posts: [makePost()], invalidCount: 0 });
    const { useCase, runs, posts } = setup([broken, reddit]);

    await useCase.execute();

    expect(posts.items.size).toBe(1);
    const byPlatform = Object.fromEntries(runs.runs.map((r) => [r.platform, r]));
    expect(byPlatform["x"]).toMatchObject({ status: "failed", error: "boom", itemCount: 0 });
    expect(byPlatform["reddit"]?.status).toBe("ok");
  });

  it("records needs_login without retrying", async () => {
    const instagram = new ScriptedCollector("instagram", { status: "needs_login", posts: [], invalidCount: 0 });
    const { useCase, runs } = setup([instagram]);
    await useCase.execute();
    expect(instagram.calls).toBe(1);
    expect(runs.runs[0]?.status).toBe("needs_login");
  });

  it("can run a single platform", async () => {
    const reddit = new ScriptedCollector("reddit", { status: "ok", posts: [], invalidCount: 0 });
    const x = new ScriptedCollector("x", { status: "ok", posts: [], invalidCount: 0 });
    const { useCase } = setup([reddit, x]);
    await useCase.execute("x");
    expect(reddit.calls).toBe(0);
    expect(x.calls).toBe(1);
  });

  it("marks the run failed when embedding fails", async () => {
    const reddit = new ScriptedCollector("reddit", { status: "ok", posts: [makePost()], invalidCount: 0 });
    const { useCase, runs, embedder } = setup([reddit]);
    embedder.embed = () => Promise.reject(new Error("embedding service down"));
    await useCase.execute();
    expect(runs.runs[0]).toMatchObject({ status: "failed", error: "embedding service down" });
  });
});
