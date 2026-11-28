import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createRng } from "@planner/domain";
import {
  BuildDailyTask,
  CollectPosts,
  RankPosts,
  RecordPostedLink,
  TrackPostMetrics,
  UpdatePlaybook,
  type Clock,
  type Embedder,
  type TrackingJob,
} from "@planner/application";
import { RedditCollector } from "./collectors/reddit/collector";
import { PlatformPostReader } from "./collectors/reader";
import listing from "./collectors/reddit/fixtures/listing.json";
import {
  DrizzleAnalysisRepository,
  DrizzleCollectorRunRepository,
  DrizzleLearningRepository,
  DrizzleNicheRepository,
  DrizzlePlaybookRepository,
  DrizzlePostRepository,
  DrizzleSnapshotRepository,
  DrizzleTaskRepository,
} from "./db/repositories";
import { ScraplingEnricher } from "./enrichment/enricher";
import { FakeScraper } from "./scrapling/testing";
import { createTestUser, startTestDatabase, type TestDatabase } from "./db/testing";

let database: TestDatabase;
beforeAll(async () => {
  database = await startTestDatabase();
});
afterAll(async () => {
  await database.stop();
});

class MutableClock implements Clock {
  constructor(public current: Date) {}
  now(): Date {
    return this.current;
  }
}

const embedder: Embedder = {
  model: "e2e-model",
  dimensions: 384,
  duplicateThreshold: 0.9,
  embed: (texts) =>
    Promise.resolve(
      texts.map((t) => {
        const v = new Array<number>(384).fill(0);
        v[t.length % 384] = 1;
        v[(t.length * 7) % 384] = 0.5;
        return v;
      }),
    ),
};

type Json = Record<string, unknown>;
const scriptedLlm = (responses: ((prompt: string) => Json)[]) => ({
  generateObject: <T>({ schema, prompt }: { schema: { parse(v: unknown): T }; prompt: string }): Promise<T> => {
    const next = responses.shift();
    if (!next) return Promise.reject(new Error("LLM script exhausted"));
    return Promise.resolve(schema.parse(next(prompt)));
  },
});

describe("full pipeline against a real database", () => {
  it("collects, ranks, builds a task, records the posted link, tracks results and writes a playbook", async () => {
    const { db } = database;
    const uid = await createTestUser(db);
    const clock = new MutableClock(new Date("2026-11-27T06:00:00Z"));
    const posts = new DrizzlePostRepository(db, uid);
    const snapshots = new DrizzleSnapshotRepository(db);
    const analyses = new DrizzleAnalysisRepository(db, uid);
    const niche = new DrizzleNicheRepository(db, uid);
    const runs = new DrizzleCollectorRunRepository(db, clock, uid);
    const tasks = new DrizzleTaskRepository(db, uid);
    const playbooks = new DrizzlePlaybookRepository(db, uid);
    const learning = new DrizzleLearningRepository(db, uid);

    await niche.save(
      { description: "AI for solo founders", keywords: ["ai agents"], hashtags: [], subreddits: ["SaaS"], seedAccounts: [], audience: "founders", voiceNotes: "plain" },
      true,
    );

    const listingBody = JSON.stringify(
      JSON.parse(JSON.stringify(listing).replaceAll("1795600000", String(Math.floor(clock.current.getTime() / 1000) - 86_400))),
    );
    const scraper = new FakeScraper({ http: { status: 200, body: listingBody } });

    // 1. Collect
    const collected = await new CollectPosts({
      collectors: [new RedditCollector(scraper)],
      posts,
      snapshots,
      runs,
      niche,
      embedder,
      clock,
    }).execute();
    expect(collected[0]).toMatchObject({ platform: "reddit", status: "ok", itemCount: 2 });
    expect([...(await runs.healthyPlatforms())]).toEqual(["reddit"]);

    // 2. Rank + 3. Build the daily task
    const brief = {
      hook: "I quit planning and shipped in public",
      structure: [
        { beat: "Claim", note: "State the result first" },
        { beat: "Proof", note: "Show one real figure" },
        { beat: "Ask", note: "End on a question" },
      ],
      whatToChange: ["Swap in your own numbers"],
      caption: "Ship first, plan later.",
      suggestedPostTime: "Tuesday 09:00",
      metricToWatch: "comments",
      inspiration: { url: "https://placeholder.example", authorHandle: "placeholder" },
    };
    const llm = scriptedLlm([
      (prompt) => {
        const ids = [...prompt.matchAll(/<post id="([^"]+)"/g)].map((m) => m[1] ?? "");
        return {
          posts: ids.map((id, i) => ({ id, nicheFit: 9 - i, hookStrength: 8, recreatability: 8, freshness: 7, hookType: "contrarian", format: "text", topic: "shipping" })),
        };
      },
      () => brief,
    ]);
    const rankPosts = new RankPosts({ posts, analyses, niche, llm, clock });
    const build = new BuildDailyTask({
      tasks,
      runs,
      niche,
      playbooks,
      ranker: rankPosts,
      enricher: new ScraplingEnricher(new FakeScraper({ http: { status: 200, body: "<html>" } })),
      llm,
      rng: createRng(7),
      clock,
      explorationFloor: 0,
    });
    const built = await build.execute();
    expect(built.tasks).toHaveLength(1);
    const task = built.tasks[0];
    if (!task) throw new Error("expected a task");
    expect(task).toMatchObject({ date: "2026-11-27", platform: "reddit", status: "pending" });
    expect(task.brief.inspiration.url).toContain("reddit.com");
    expect(built.skipped.map((s) => s.platform)).toContain("x");
    expect((await build.execute()).tasks.map((t) => t.id)).toEqual([task.id]);

    // 4. The creator posts and pastes the link
    const myUrl = "https://www.reddit.com/r/SaaS/comments/1mine/my_post/";
    const myThread = (likes: number, comments: number) =>
      JSON.stringify([
        { data: { children: [{ data: { id: "1mine", title: "My post", selftext: "body", author: "me", permalink: "/r/SaaS/comments/1mine/my_post/", ups: likes, num_comments: comments, created_utc: Math.floor(clock.current.getTime() / 1000), is_self: true } }] } },
        { data: { children: [] } },
      ]);
    const reader = new PlatformPostReader(new FakeScraper({ http: { status: 200, body: myThread(5, 1) } }), clock, () => "state.json");
    const scheduled: TrackingJob[] = [];
    const record = new RecordPostedLink({ tasks, posts, snapshots, reader, embedder, scheduler: { schedule: (j) => { scheduled.push(j); return Promise.resolve(); } }, clock });
    const mine = await record.execute({ taskId: task.id, url: myUrl });
    expect(mine.source).toBe("own");
    expect((await tasks.findById(task.id))?.status).toBe("posted");
    expect(scheduled.map((j) => j.horizon)).toEqual(["24h", "72h"]);

    // 5. Tracking at 72h
    clock.current = new Date("2026-11-30T06:00:00Z");
    const strongReader = new PlatformPostReader(new FakeScraper({ http: { status: 200, body: myThread(900, 120) } }), clock, () => "state.json");
    const lift = await new TrackPostMetrics({ tasks, posts, snapshots, reader: strongReader, clock }).execute({ taskId: task.id, postId: mine.id, horizon: "72h" });
    expect(lift).toBeGreaterThan(1);
    expect((await tasks.findById(task.id))?.status).toBe("measured");
    const snapshotCount = await db.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM post_metric_snapshots WHERE post_id = ${mine.id}`);
    expect(Number(snapshotCount.rows[0]?.n)).toBe(2);

    // The bandit now sees one rewarded pull on that arm
    const arm = (await tasks.armStats()).find((a) => a.arm.platform === "reddit" && a.arm.format === "discussion");
    expect(arm?.pulls).toBe(1);
    expect(arm?.totalReward).toBeGreaterThan(0.5);

    // 6. Playbook needs three outcomes; add two more measured tasks to reach the threshold
    for (const [i, date] of ["2026-11-20", "2026-11-21"].entries()) {
      const src = await posts.upsert({ platform: "reddit", source: "collected", externalId: `old${i}`, url: `https://www.reddit.com/r/x/comments/old${i}/t/`, authorHandle: "a", text: `old ${i}`, mediaType: "text", postedAt: new Date("2026-11-19T00:00:00Z"), metrics: {} }, null);
      const t = await tasks.insert({ date, platform: "reddit", format: "discussion", sourcePostId: src.id, brief, playbookId: null });
      await tasks.saveOutcome({ taskId: t.id, horizon: "72h", lift: 0.8 });
      await tasks.setStatus(t.id, "measured");
    }
    const evidence = (await learning.outcomeRows(new Date("2026-01-01T00:00:00Z"))).map((r) => r.taskId);
    expect(evidence).toHaveLength(3);

    const updater = new UpdatePlaybook({
      learning,
      playbooks,
      clock,
      llm: scriptedLlm([() => ({ rules: [{ rule: "Contrarian hooks do well on Reddit.", evidenceTaskIds: evidence }] })]),
    });
    const playbook = await updater.execute();
    expect(playbook?.content).toContain("supported");
    expect((await playbooks.getActive())?.id).toBe(playbook?.id);
    expect((await tasks.findById(task.id))?.status).toBe("learned");

    // Tomorrow's task is built with the playbook attached
    clock.current = new Date("2026-11-28T06:00:00Z");
    await posts.upsert({ platform: "reddit", source: "collected", externalId: "fresh", url: "https://www.reddit.com/r/SaaS/comments/fresh/t/", authorHandle: "z", text: "A fresh one about pricing a micro SaaS", mediaType: "text", postedAt: new Date("2026-11-27T20:00:00Z"), metrics: { likes: 700, comments: 90 }, authorFollowers: 300 }, { model: "e2e-model", vector: (await embedder.embed(["A fresh one about pricing a micro SaaS"]))[0] ?? [] });
    await runs.record({ platform: "reddit", startedAt: clock.current, finishedAt: clock.current, status: "ok", itemCount: 1, invalidCount: 0, error: null });
    const nextLlm = scriptedLlm([
      (prompt) => ({ posts: [...prompt.matchAll(/<post id="([^"]+)"/g)].map((m, i) => ({ id: m[1] ?? "", nicheFit: 9 - i, hookStrength: 8, recreatability: 8, freshness: 9, hookType: "story", format: "text", topic: "pricing" })) }),
      (prompt) => {
        expect(prompt).toContain("Contrarian hooks do well on Reddit.");
        return brief;
      },
    ]);
    const tomorrowResult = await new BuildDailyTask({
      tasks, runs, niche, playbooks,
      ranker: new RankPosts({ posts, analyses, niche, llm: nextLlm, clock }),
      enricher: new ScraplingEnricher(new FakeScraper({ http: { status: 200, body: "<html>" } })),
      llm: nextLlm, rng: createRng(3), clock, explorationFloor: 0,
    }).execute();
    const tomorrow = tomorrowResult.tasks[0];
    if (!tomorrow) throw new Error("expected tomorrow's task");
    expect(tomorrow.date).toBe("2026-11-28");
    expect(tomorrow.playbookId).toBe(playbook?.id);
    expect(tomorrow.sourcePostId).not.toBe(task.sourcePostId);
  });
});

describe("two people running the pipeline on one database", () => {
  it("each collect into their own pool from the same posts, each get their own task, and neither sees the other's post", async () => {
    const { db } = database;
    const clock = new MutableClock(new Date("2026-11-27T06:00:00Z"));
    const listingBody = JSON.stringify(
      JSON.parse(JSON.stringify(listing).replaceAll("1795600000", String(Math.floor(clock.current.getTime() / 1000) - 86_400))),
    );
    const brief = {
      hook: "Rough drafts beat polished silence",
      structure: [
        { beat: "Claim", note: "Open on the outcome" },
        { beat: "Proof", note: "Add one real figure" },
      ],
      whatToChange: ["Use your own numbers"],
      caption: "Publish the draft.",
      suggestedPostTime: "Tue 09:00",
      metricToWatch: "comments",
      inspiration: { url: "https://placeholder.example", authorHandle: "placeholder" },
    };
    const gradeAll = (prompt: string): Json => ({
      posts: [...prompt.matchAll(/<post id="([^"]+)"/g)].map((m, i) => ({ id: m[1] ?? "", nicheFit: 9 - i, hookStrength: 8, recreatability: 8, freshness: 7, hookType: "contrarian", format: "text", topic: "shipping" })),
    });

    const wire = async (email: string, description: string) => {
      const uid = await createTestUser(db, email);
      const posts = new DrizzlePostRepository(db, uid);
      const snapshots = new DrizzleSnapshotRepository(db);
      const analyses = new DrizzleAnalysisRepository(db, uid);
      const niche = new DrizzleNicheRepository(db, uid);
      const runs = new DrizzleCollectorRunRepository(db, clock, uid);
      const tasks = new DrizzleTaskRepository(db, uid);
      await niche.save({ description, keywords: ["k"], hashtags: [], subreddits: ["SaaS"], seedAccounts: [], audience: "a", voiceNotes: "v" }, true);
      const collect = new CollectPosts({
        collectors: [new RedditCollector(new FakeScraper({ http: { status: 200, body: listingBody } }))],
        posts,
        snapshots,
        runs,
        niche,
        embedder,
        clock,
      });
      // A spare brief, in case the first is rejected for sitting too close to the source post it drew on.
      const llm = scriptedLlm([gradeAll, () => brief, () => brief]);
      const build = new BuildDailyTask({
        tasks,
        runs,
        niche,
        playbooks: new DrizzlePlaybookRepository(db, uid),
        ranker: new RankPosts({ posts, analyses, niche, llm, clock }),
        enricher: new ScraplingEnricher(new FakeScraper({ http: { status: 200, body: "<html>" } })),
        llm,
        rng: createRng(7),
        clock,
        explorationFloor: 0,
      });
      return { uid, posts, snapshots, runs, tasks, collect, build };
    };

    const alice = await wire("alice@example.com", "AI for solo founders");
    const bob = await wire("bob@example.com", "Gardening for beginners");

    await alice.collect.execute();
    await bob.collect.execute();
    // The same two posts are stored once and sit in both pools.
    const both = await db.execute<{ n: string }>(
      sql`SELECT count(*)::text AS n FROM user_posts a JOIN user_posts b ON a.post_id = b.post_id WHERE a.user_id = ${alice.uid} AND b.user_id = ${bob.uid}`,
    );
    expect(Number(both.rows[0]?.n)).toBe(2);
    expect(await alice.posts.listCollectedSince(new Date("2026-01-01T00:00:00Z"))).toHaveLength(2);

    const aliceDay = await alice.build.execute();
    const bobDay = await bob.build.execute();
    expect(aliceDay.tasks.map((t) => t.platform)).toEqual(["reddit"]);
    expect(bobDay.tasks.map((t) => t.platform)).toEqual(["reddit"]);
    const [aliceTask, bobTask] = [aliceDay.tasks[0], bobDay.tasks[0]];
    expect(aliceTask?.id).not.toBe(bobTask?.id);
    expect(await alice.tasks.findById(bobTask?.id ?? "")).toBeNull();
    expect(await bob.tasks.findById(aliceTask?.id ?? "")).toBeNull();
    expect((await alice.tasks.listByDate("2026-11-27")).map((t) => t.id)).toEqual([aliceTask?.id]);

    // Alice posts. Bob's pool, tasks and spend are untouched.
    const own = await alice.posts.upsert({ platform: "reddit", source: "own", externalId: "alice-own", url: "https://www.reddit.com/r/SaaS/comments/alice/p/", authorHandle: "alice", text: "mine", mediaType: "text", postedAt: clock.current, metrics: {} }, null);
    await alice.tasks.markPosted(aliceTask?.id ?? "", own.id);
    expect((await alice.tasks.findById(aliceTask?.id ?? ""))?.status).toBe("posted");
    expect((await bob.tasks.findById(bobTask?.id ?? ""))?.status).toBe("pending");
    expect(await bob.posts.listRecentOwn(10)).toEqual([]);
    expect(await bob.posts.findById(own.id)).toBeNull();
    const since = new Date(clock.current.getTime() - 86_400_000);
    expect(await alice.runs.spentSince(since)).toBe(0);
  });
});
