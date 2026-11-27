import type { Platform, PostFormat } from "@planner/domain";

export const PLATFORM_LABEL: Readonly<Record<Platform, string>> = {
  linkedin: "LinkedIn",
  x: "X",
  reddit: "Reddit",
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  threads: "Threads",
};

export const FORMAT_LABEL: Readonly<Record<PostFormat, string>> = {
  text_post: "Text post",
  thread: "Thread",
  discussion: "Discussion post",
  image_post: "Image post",
  carousel: "Carousel",
  short_video: "Short video",
};

export const formatLabel = (format: string): string => {
  const known: Partial<Record<string, string>> = FORMAT_LABEL;
  return known[format] ?? format.replaceAll("_", " ");
};

export const liftToMultiple = (lift: number): number => Math.exp(lift);

export const describeLift = (lift: number): string => {
  const multiple = liftToMultiple(lift);
  if (multiple >= 1.05) return `${multiple.toFixed(1)}x your usual`;
  if (multiple <= 0.95) return `${(1 / multiple).toFixed(1)}x below your usual`;
  return "about your usual";
};

export const compactNumber = (value: number): string =>
  new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);

export const longDate = (iso: string): string =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

export const timeAgo = (date: Date, now: Date): string => {
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
};

/** "a" or "an" for a lower-case noun phrase. */
export const withArticle = (phrase: string): string => `${/^[aeiou]/i.test(phrase) ? "an" : "a"} ${phrase}`;
