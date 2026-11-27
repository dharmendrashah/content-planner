import { z } from "zod";
import { PlatformSchema } from "./platform";

const count = z.number().int().nonnegative();

export const MetricsSchema = z.object({
  views: count.optional(),
  likes: count.optional(),
  comments: count.optional(),
  shares: count.optional(),
  saves: count.optional(),
  reach: count.optional(),
});
export type Metrics = z.infer<typeof MetricsSchema>;

export const MediaTypeSchema = z.enum(["text", "image", "video", "carousel", "link"]);
export type MediaType = z.infer<typeof MediaTypeSchema>;

export const PostSourceSchema = z.enum(["collected", "own"]);
export type PostSource = z.infer<typeof PostSourceSchema>;

export const PostSchema = z.object({
  platform: PlatformSchema,
  source: PostSourceSchema,
  externalId: z.string().min(1),
  url: z.url(),
  authorHandle: z.string().min(1),
  authorFollowers: count.optional(),
  text: z.string(),
  mediaType: MediaTypeSchema,
  postedAt: z.date(),
  metrics: MetricsSchema,
});
export type Post = z.infer<typeof PostSchema>;

export const MetricSnapshotSchema = z.object({
  postId: z.string().min(1),
  capturedAt: z.date(),
  metrics: MetricsSchema,
});
export type MetricSnapshot = z.infer<typeof MetricSnapshotSchema>;
