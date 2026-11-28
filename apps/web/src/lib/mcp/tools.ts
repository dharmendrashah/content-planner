import { z } from "zod";
import {
  BriefTooCloseError,
  InvalidPostUrlError,
  InvalidTaskStateError,
  NoApprovedNicheError,
  NoHealthyPlatformError,
  TaskNotFoundError,
  buildRecreationPrompt,
  type AgentTools,
  type AnalysisRepository,
  type NicheRepository,
  type PostRepository,
  type RecordPostedLink,
  type SkipTask,
  type TaskRepository,
} from "@planner/application";
import { PLATFORMS, PlatformSchema, type Task } from "@planner/domain";

/** What the tools may touch. All of it already belongs to one signed-in user. */
export interface McpDeps {
  today(): string;
  now(): Date;
  tasks: Pick<TaskRepository, "listByDate" | "findById" | "listRecent">;
  sources: Pick<PostRepository, "findById">;
  analyses: Pick<AnalysisRepository, "find">;
  niche: Pick<NicheRepository, "getApproved">;
  agent: Pick<AgentTools, "findSimilarPosts" | "getTrending" | "getOutcomes" | "getPlaybook">;
  recordPostedLink: Pick<RecordPostedLink, "execute"> | { execute(input: { taskId: string; url: string }): Promise<unknown> };
  skipTask: Pick<SkipTask, "execute">;
}

/** A failure whose message is safe and useful to show to the assistant. */
export class ToolError extends Error {}

const KNOWN_ERRORS = [ToolError, InvalidPostUrlError, InvalidTaskStateError, NoApprovedNicheError, NoHealthyPlatformError, TaskNotFoundError, BriefTooCloseError];
export const isKnownToolError = (error: unknown): error is Error => KNOWN_ERRORS.some((E) => error instanceof E);

export interface Tool {
  readonly name: string;
  readonly description: string;
  /** True when the tool only reads. The two that write are marked so a client can ask before running them. */
  readonly readOnly: boolean;
  readonly schema: z.ZodType;
  run(args: unknown, deps: McpDeps): Promise<unknown>;
}

const defineTool = <S extends z.ZodType>(tool: {
  name: string;
  description: string;
  readOnly: boolean;
  schema: S;
  run: (args: z.infer<S>, deps: McpDeps) => Promise<unknown>;
}): Tool => ({ ...tool, run: (args, deps) => tool.run(args as z.infer<S>, deps) });

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the form YYYY-MM-DD")
  .describe("A day, as YYYY-MM-DD in your own timezone.");
const platform = PlatformSchema.describe(`One of: ${PLATFORMS.join(", ")}.`);
const limit = z.number().int().min(1).max(20).optional().describe("How many to return. Default 5, at most 20.");
const taskId = z.string().min(1).describe("The id of a task, from get_today_tasks or list_recent_tasks.");

const taskView = (t: Task) => ({
  id: t.id,
  date: t.date,
  platform: t.platform,
  format: t.format,
  status: t.status,
  brief: t.brief,
  publishedPostId: t.publishedPostId,
  skipReason: t.skipReason,
});

const taskSummary = (t: Task) => ({ id: t.id, date: t.date, platform: t.platform, format: t.format, status: t.status });

export const TOOLS: readonly Tool[] = [
  defineTool({
    name: "get_today_tasks",
    description:
      "The posts to make on a day, one per platform, each with its brief: the hook, the beats, what to change, the caption, the best time to post and, for text platforms, ready-to-paste sample posts. Defaults to today in your timezone. Start here.",
    readOnly: true,
    schema: z.object({ date: date.optional() }),
    run: async ({ date: day }, deps) => {
      const viewDate = day ?? deps.today();
      const found = await deps.tasks.listByDate(viewDate);
      return { date: viewDate, tasks: [...found].sort((a, b) => PLATFORMS.indexOf(a.platform) - PLATFORMS.indexOf(b.platform)).map(taskView) };
    },
  }),
  defineTool({
    name: "get_task",
    description:
      "One task in full: its brief, the post it was inspired by (link, author, text, numbers), how that post was classified, and a ready-made prompt you can follow to write the new post. Use it to draft the post for the task.",
    readOnly: true,
    schema: z.object({ taskId }),
    run: async ({ taskId: id }, deps) => {
      const task = await deps.tasks.findById(id);
      if (!task) throw new ToolError(`Task ${id} was not found.`);
      const [source, analysis, niche] = await Promise.all([deps.sources.findById(task.sourcePostId), deps.analyses.find(task.sourcePostId), deps.niche.getApproved()]);
      return {
        ...taskView(task),
        source: source ? { url: source.url, platform: source.platform, author: source.authorHandle, text: source.text, metrics: source.metrics } : null,
        analysis: analysis ? { hookType: analysis.hookType, topic: analysis.topic, mechanism: analysis.mechanism ?? null } : null,
        recreationPrompt:
          source && niche ? buildRecreationPrompt({ niche, source, analysis, brief: task.brief, platform: task.platform, format: task.format, now: deps.now() }) : null,
      };
    },
  }),
  defineTool({
    name: "list_recent_tasks",
    description: "The latest tasks across all days with their status (pending, posted, measured, learned, skipped, expired). Use it to see what is still to do or what was posted.",
    readOnly: true,
    schema: z.object({ limit: z.number().int().min(1).max(100).optional().describe("How many tasks. Default 20, at most 100.") }),
    run: async ({ limit: n }, deps) => ({ tasks: (await deps.tasks.listRecent(n ?? 20)).map(taskSummary) }),
  }),
  defineTool({
    name: "get_niche",
    description: "The approved niche that decides what is collected: description, keywords, hashtags, subreddits, seed accounts, audience and voice notes. Null if none is approved yet (set one up in the web app).",
    readOnly: true,
    schema: z.object({}),
    run: async (_args, deps) => ({ niche: await deps.niche.getApproved() }),
  }),
  defineTool({
    name: "find_similar_posts",
    description: "Collected posts whose meaning is closest to some text. Use it to find what already works for an idea before writing, or to check a draft against existing posts.",
    readOnly: true,
    schema: z.object({ text: z.string().min(3).describe("The idea or draft to match, in a sentence or more."), platform: platform.optional(), limit }),
    run: async (args, deps) => ({
      posts: await deps.agent.findSimilarPosts({ text: args.text, ...(args.platform ? { platform: args.platform } : {}), ...(args.limit ? { limit: args.limit } : {}) }),
    }),
  }),
  defineTool({
    name: "get_trending_posts",
    description: "The collected posts doing best over the last 7 days on one platform, ranked by engagement and freshness.",
    readOnly: true,
    schema: z.object({ platform, limit }),
    run: async (args, deps) => ({ posts: await deps.agent.getTrending({ platform: args.platform, ...(args.limit ? { limit: args.limit } : {}) }) }),
  }),
  defineTool({
    name: "get_results",
    description:
      "How your own posts performed, one row per measured post: platform, format, hook type, topic and lift. Lift is a log ratio against your median, so exp(lift) is the multiple (lift 0.69 is about 2x).",
    readOnly: true,
    schema: z.object({ sinceDays: z.number().int().min(1).max(365).optional().describe("Look back this many days. Default 60.") }),
    run: async (args, deps) => ({ results: await deps.agent.getOutcomes(args.sinceDays ? { sinceDays: args.sinceDays } : {}) }),
  }),
  defineTool({
    name: "get_playbook",
    description: "The current playbook: rules about what works for you, written each week from your results. Read it before drafting so the post follows them.",
    readOnly: true,
    schema: z.object({}),
    run: async (_args, deps) => ({ playbook: await deps.agent.getPlaybook() }),
  }),
  defineTool({
    name: "record_posted_link",
    description:
      "Tell Daybook you posted a task, with the link to the live post. It marks the task posted and starts tracking the post's results after 1 day and after 3 days. This changes data and spends a little on the tracking reads, so use it only after the post is live.",
    readOnly: false,
    schema: z.object({ taskId, url: z.url().describe("The link to your published post. It must be on the task's platform.") }),
    run: async (args, deps) => {
      await deps.recordPostedLink.execute({ taskId: args.taskId, url: args.url });
      return { ok: true, message: "Tracking started. Results appear after 1 day and after 3 days." };
    },
  }),
  defineTool({
    name: "skip_task",
    description: "Skip a pending task with a reason, for example that you will not post on that platform today. It cannot be undone. Tomorrow gets a new task.",
    readOnly: false,
    schema: z.object({ taskId, reason: z.string().min(1).max(500).describe("Why it is skipped, in a few words.") }),
    run: async (args, deps) => {
      await deps.skipTask.execute({ taskId: args.taskId, reason: args.reason });
      return { ok: true };
    },
  }),
];
