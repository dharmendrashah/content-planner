import {
  TRACKED_HORIZONS,
  HORIZON_HOURS,
  type Post,
  type PostFormat,
  type Task,
  canTransition,
  urlBelongsToPlatform,
  type MediaType,
} from "@planner/domain";
import { InvalidPostUrlError, InvalidTaskStateError, TaskNotFoundError } from "./errors";
import type {
  Clock,
  Embedder,
  OwnPostReader,
  PostRepository,
  SnapshotRepository,
  StoredPost,
  TaskRepository,
  TrackingScheduler,
} from "./ports";

const MEDIA_FOR_FORMAT: Readonly<Record<PostFormat, MediaType>> = {
  text_post: "text",
  thread: "text",
  discussion: "text",
  image_post: "image",
  carousel: "carousel",
  short_video: "video",
};

export interface RecordPostedLinkDeps {
  readonly tasks: TaskRepository;
  readonly posts: PostRepository;
  readonly snapshots: SnapshotRepository;
  readonly reader: OwnPostReader;
  readonly embedder: Embedder;
  readonly scheduler: TrackingScheduler;
  readonly clock: Clock;
}

const fallbackPost = (task: Task, url: string, now: Date): Post => ({
  platform: task.platform,
  source: "own",
  externalId: url,
  url,
  authorHandle: "me",
  text: `${task.brief.hook}\n\n${task.brief.caption}`,
  mediaType: MEDIA_FOR_FORMAT[task.format],
  postedAt: now,
  metrics: {},
});

export class RecordPostedLink {
  constructor(private readonly deps: RecordPostedLinkDeps) {}

  async execute(input: { taskId: string; url: string }): Promise<StoredPost> {
    const { tasks, posts, snapshots, reader, embedder, scheduler, clock } = this.deps;
    const task = await tasks.findById(input.taskId);
    if (!task) throw new TaskNotFoundError(input.taskId);
    if (!canTransition(task.status, "posted")) throw new InvalidTaskStateError(task.status, "posted");
    if (!urlBelongsToPlatform(task.platform, input.url)) throw new InvalidPostUrlError(task.platform);

    const now = clock.now();
    const read = await reader.read(task.platform, input.url).catch(() => null);
    const own: Post = { ...(read ?? fallbackPost(task, input.url, now)), source: "own", url: input.url };

    const [vector] = await embedder.embed([own.text]);
    const stored = await posts.upsert(own, vector ? { model: embedder.model, vector } : null);
    await snapshots.append(stored.id, now, own.metrics);
    await tasks.markPosted(task.id, stored.id);

    for (const horizon of TRACKED_HORIZONS) {
      await scheduler.schedule({
        taskId: task.id,
        postId: stored.id,
        horizon,
        runAt: new Date(now.getTime() + HORIZON_HOURS[horizon] * 3_600_000),
      });
    }
    return stored;
  }
}
