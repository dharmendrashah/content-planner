import { type Horizon, baselineOf, canTransition, engagementScore, liftOf } from "@planner/domain";
import { TaskNotFoundError } from "./errors";
import type { Clock, OwnPostReader, PostRepository, SnapshotRepository, TaskRepository } from "./ports";

export interface TrackPostMetricsDeps {
  readonly tasks: TaskRepository;
  readonly posts: PostRepository;
  readonly snapshots: SnapshotRepository;
  readonly reader: OwnPostReader;
  readonly clock: Clock;
  readonly baselineSampleSize?: number;
}

export class MetricsUnavailableError extends Error {
  constructor(url: string) {
    super(`Could not read metrics for ${url}.`);
    this.name = "MetricsUnavailableError";
  }
}

export class TrackPostMetrics {
  constructor(private readonly deps: TrackPostMetricsDeps) {}

  async execute(input: { taskId: string; postId: string; horizon: Horizon }): Promise<number> {
    const { tasks, posts, snapshots, reader, clock } = this.deps;
    const task = await tasks.findById(input.taskId);
    if (!task) throw new TaskNotFoundError(input.taskId);
    const post = await posts.findById(input.postId);
    if (!post) throw new MetricsUnavailableError(`post ${input.postId}`);

    const current = await reader.read(post.platform, post.url).catch(() => null);
    if (!current || Object.keys(current.metrics).length === 0) throw new MetricsUnavailableError(post.url);
    await snapshots.append(post.id, clock.now(), current.metrics);

    const history = await posts.listRecentOwn(this.deps.baselineSampleSize ?? 30);
    const baseline = baselineOf(
      history.filter((p) => p.platform === post.platform && p.id !== post.id).map((p) => engagementScore(p.metrics)),
    );
    const lift = liftOf(engagementScore(current.metrics), baseline);
    await tasks.saveOutcome({ taskId: task.id, horizon: input.horizon, lift });

    if (input.horizon === "72h" && canTransition(task.status, "measured")) {
      await tasks.setStatus(task.id, "measured");
    }
    return lift;
  }
}
