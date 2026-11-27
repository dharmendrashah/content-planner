import { describe, expect, it } from "vitest";
import type { Brief, Task } from "@planner/domain";
import { InvalidPostUrlError, InvalidTaskStateError, TaskNotFoundError } from "./errors";
import { RecordPostedLink } from "./record-posted-link";
import { SkipTask } from "./skip-task";
import { MetricsUnavailableError, TrackPostMetrics } from "./track-post-metrics";
import {
  FakeEmbedder,
  FakeReader,
  FakeScheduler,
  FixedClock,
  InMemoryPosts,
  InMemorySnapshots,
  InMemoryTasks,
  makePost,
} from "./testing/fakes";

const brief: Brief = {
  hook: "I stopped planning",
  structure: [{ beat: "Hook", note: "claim" }],
  whatToChange: ["numbers"],
  caption: "Ship first.",
  suggestedPostTime: "Tue 9:00",
  metricToWatch: "saves",
  inspiration: { url: "https://example.com/p", authorHandle: "x" },
};

const clock = new FixedClock(new Date("2026-11-27T12:00:00Z"));

const pendingTask = async (tasks: InMemoryTasks, platform: Task["platform"] = "reddit") =>
  tasks.insert({ date: "2026-11-27", platform, format: "discussion", sourcePostId: "s1", brief, playbookId: null });

const setup = (reader = new FakeReader(null)) => {
  const tasks = new InMemoryTasks();
  const posts = new InMemoryPosts();
  const snapshots = new InMemorySnapshots();
  const scheduler = new FakeScheduler();
  const embedder = new FakeEmbedder();
  const record = new RecordPostedLink({ tasks, posts, snapshots, reader, embedder, scheduler, clock });
  const track = new TrackPostMetrics({ tasks, posts, snapshots, reader, clock });
  return { tasks, posts, snapshots, scheduler, reader, record, track, skip: new SkipTask(tasks) };
};

describe("RecordPostedLink", () => {
  const url = "https://www.reddit.com/r/SaaS/comments/mine1/my_post/";

  it("stores the published post, marks the task posted and schedules four checks", async () => {
    const reader = new FakeReader(makePost({ source: "collected", externalId: "mine1", url, metrics: { likes: 3 } }));
    const { tasks, posts, scheduler, snapshots, record } = setup(reader);
    const task = await pendingTask(tasks);

    const stored = await record.execute({ taskId: task.id, url });

    expect(stored.source).toBe("own");
    expect(posts.items.get(stored.id)?.embeddingModel).toBe("fake-model");
    expect((await tasks.findById(task.id))?.status).toBe("posted");
    expect((await tasks.findById(task.id))?.publishedPostId).toBe(stored.id);
    expect(snapshots.rows).toHaveLength(1);
    expect(scheduler.jobs.map((j) => j.horizon)).toEqual(["1h", "24h", "72h", "7d"]);
    expect(scheduler.jobs[1]?.runAt.toISOString()).toBe("2026-11-28T12:00:00.000Z");
  });

  it("still records the post when the platform cannot be read, using the brief as text", async () => {
    const { tasks, record, posts } = setup(new FakeReader(new Error("blocked")));
    const task = await pendingTask(tasks);
    const stored = await record.execute({ taskId: task.id, url });
    expect(stored.text).toContain("I stopped planning");
    expect(posts.items.size).toBe(1);
  });

  it("rejects a link from the wrong platform", async () => {
    const { tasks, record } = setup();
    const task = await pendingTask(tasks);
    await expect(record.execute({ taskId: task.id, url: "https://x.com/a/status/1" })).rejects.toBeInstanceOf(InvalidPostUrlError);
  });

  it("rejects an unknown task and a task that is not pending", async () => {
    const { tasks, record, skip } = setup();
    await expect(record.execute({ taskId: "nope", url })).rejects.toBeInstanceOf(TaskNotFoundError);
    const task = await pendingTask(tasks);
    await skip.execute({ taskId: task.id, reason: "busy" });
    await expect(record.execute({ taskId: task.id, url })).rejects.toBeInstanceOf(InvalidTaskStateError);
  });
});

describe("SkipTask", () => {
  it("stores the reason, defaulting when blank", async () => {
    const { tasks, skip } = setup();
    const a = await pendingTask(tasks);
    await skip.execute({ taskId: a.id, reason: "  too busy  " });
    expect((await tasks.findById(a.id))?.skipReason).toBe("too busy");
    const b = await tasks.insert({ date: "2026-11-28", platform: "x", format: "thread", sourcePostId: "s2", brief, playbookId: null });
    await skip.execute({ taskId: b.id, reason: "" });
    expect((await tasks.findById(b.id))?.skipReason).toBe("No reason given");
  });

  it("cannot skip a task that was already posted", async () => {
    const { tasks, skip } = setup();
    const task = await pendingTask(tasks);
    await tasks.markPosted(task.id, "p");
    await expect(skip.execute({ taskId: task.id, reason: "x" })).rejects.toBeInstanceOf(InvalidTaskStateError);
  });
});

describe("TrackPostMetrics", () => {
  const url = "https://www.reddit.com/r/SaaS/comments/mine1/my_post/";

  const posted = async (ctx: ReturnType<typeof setup>) => {
    const task = await pendingTask(ctx.tasks);
    const post = await ctx.posts.upsert(makePost({ source: "own", externalId: "mine1", url }), null);
    await ctx.tasks.markPosted(task.id, post.id);
    return { task, post };
  };

  it("snapshots current metrics and stores a lift against a default baseline", async () => {
    const ctx = setup(new FakeReader(makePost({ source: "own", url, metrics: { likes: 200, comments: 50 } })));
    const { task, post } = await posted(ctx);

    const lift = await ctx.track.execute({ taskId: task.id, postId: post.id, horizon: "24h" });

    expect(lift).toBeGreaterThan(0);
    expect(ctx.snapshots.rows).toHaveLength(1);
    expect(ctx.tasks.outcomes).toEqual([{ taskId: task.id, horizon: "24h", lift }]);
    expect((await ctx.tasks.findById(task.id))?.status).toBe("posted");
  });

  it("marks the task measured at 72h", async () => {
    const ctx = setup(new FakeReader(makePost({ source: "own", url, metrics: { likes: 10 } })));
    const { task, post } = await posted(ctx);
    await ctx.track.execute({ taskId: task.id, postId: post.id, horizon: "72h" });
    expect((await ctx.tasks.findById(task.id))?.status).toBe("measured");
  });

  it("uses the creator's own history as the baseline once there is some", async () => {
    const ctx = setup(new FakeReader(makePost({ source: "own", url, metrics: { likes: 100 } })));
    await ctx.posts.upsert(makePost({ source: "own", externalId: "old1", metrics: { likes: 100 } }), null);
    const { task, post } = await posted(ctx);
    const lift = await ctx.track.execute({ taskId: task.id, postId: post.id, horizon: "24h" });
    expect(Math.abs(lift)).toBeLessThan(1.2);
  });

  it("throws when metrics cannot be read, so the job can retry", async () => {
    const ctx = setup(new FakeReader(null));
    const { task, post } = await posted(ctx);
    await expect(ctx.track.execute({ taskId: task.id, postId: post.id, horizon: "1h" })).rejects.toBeInstanceOf(MetricsUnavailableError);
    expect(ctx.tasks.outcomes).toHaveLength(0);
  });
});
