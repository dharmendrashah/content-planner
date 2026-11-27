import { z } from "zod";

export const PLATFORMS = ["linkedin", "x", "reddit", "instagram", "tiktok", "youtube", "threads"] as const;
export const PlatformSchema = z.enum(PLATFORMS);
export type Platform = z.infer<typeof PlatformSchema>;

export const POST_FORMATS = [
  "text_post",
  "thread",
  "discussion",
  "image_post",
  "carousel",
  "short_video",
] as const;
export const PostFormatSchema = z.enum(POST_FORMATS);
export type PostFormat = z.infer<typeof PostFormatSchema>;

export const PLATFORM_FORMATS: Readonly<Record<Platform, readonly PostFormat[]>> = {
  linkedin: ["text_post", "carousel", "image_post"],
  x: ["text_post", "thread", "image_post"],
  reddit: ["discussion", "text_post"],
  instagram: ["short_video", "carousel", "image_post"],
  tiktok: ["short_video"],
  youtube: ["short_video"],
  threads: ["text_post"],
};
