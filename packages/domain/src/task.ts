import { z } from "zod";
import { PlatformSchema, PostFormatSchema } from "./platform";

export const TASK_STATUSES = ["pending", "posted", "measured", "learned", "skipped", "expired"] as const;
export const TaskStatusSchema = z.enum(TASK_STATUSES);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

const TRANSITIONS: Readonly<Record<TaskStatus, readonly TaskStatus[]>> = {
  pending: ["posted", "skipped", "expired"],
  posted: ["measured"],
  measured: ["learned"],
  learned: [],
  skipped: [],
  expired: [],
};

export const canTransition = (from: TaskStatus, to: TaskStatus): boolean => TRANSITIONS[from].includes(to);

export const BriefSchema = z.object({
  hook: z.string().min(1),
  structure: z.array(z.object({ beat: z.string().min(1), note: z.string().min(1) })).min(1),
  whatToChange: z.array(z.string().min(1)).min(1),
  script: z.string().optional(),
  shotList: z.array(z.string().min(1)).optional(),
  caption: z.string().min(1),
  suggestedPostTime: z.string().min(1),
  metricToWatch: z.string().min(1),
  inspiration: z.object({ url: z.url(), authorHandle: z.string().min(1) }),
});
export type Brief = z.infer<typeof BriefSchema>;

export const SampleSchema = z.object({ angle: z.string().min(1), text: z.string().min(1) });
export type Sample = z.infer<typeof SampleSchema>;

/** What a task stores: the brief plus optional ready-to-paste sample posts for text platforms. */
export const StoredBriefSchema = BriefSchema.extend({ samples: z.array(SampleSchema).optional() });
export type StoredBrief = z.infer<typeof StoredBriefSchema>;

/** Platforms where the post is plain text the creator can paste as is. */
export const TEXT_PLATFORMS = ["x", "reddit", "threads", "linkedin"] as const;
export const needsSamples = (platform: string, format: string): boolean =>
  platform === "linkedin" ? format === "text_post" : (TEXT_PLATFORMS as readonly string[]).includes(platform);

export const TaskSchema = z.object({
  id: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  platform: PlatformSchema,
  format: PostFormatSchema,
  sourcePostId: z.string().min(1),
  brief: StoredBriefSchema,
  status: TaskStatusSchema,
  playbookId: z.string().nullable(),
  publishedPostId: z.string().nullable(),
  skipReason: z.string().nullable(),
});
export type Task = z.infer<typeof TaskSchema>;

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0);

export const longestSharedWordRun = (a: string, b: string): number => {
  const wa = words(a);
  const wb = words(b);
  let best = 0;
  let prev = new Array<number>(wb.length + 1).fill(0);
  for (let i = 1; i <= wa.length; i++) {
    const row = new Array<number>(wb.length + 1).fill(0);
    for (let j = 1; j <= wb.length; j++) {
      if (wa[i - 1] === wb[j - 1]) {
        row[j] = (prev[j - 1] ?? 0) + 1;
        if ((row[j] ?? 0) > best) best = row[j] ?? 0;
      }
    }
    prev = row;
  }
  return best;
};
