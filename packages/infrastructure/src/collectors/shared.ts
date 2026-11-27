import { type NicheProfile, type Post, PostSchema } from "@planner/domain";
import type { CollectedBatch, CollectorStatus } from "@planner/application";
import { ScraplingError } from "../scrapling/types";

export type Json = Record<string, unknown>;

export const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const str = (value: unknown): string | undefined => (typeof value === "string" && value.length > 0 ? value : undefined);

export const num = (value: unknown): number | undefined => {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.round(value));
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return undefined;
};

export const pick = (value: unknown, ...path: string[]): unknown => {
  let current: unknown = value;
  for (const key of path) {
    if (!isRecord(current)) return undefined;
    current = current[key];
  }
  return current;
};

export const findAll = (root: unknown, predicate: (node: Json) => boolean, limit = 500): Json[] => {
  const found: Json[] = [];
  const stack: unknown[] = [root];
  while (stack.length > 0 && found.length < limit) {
    const node = stack.pop();
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
    } else if (isRecord(node)) {
      if (predicate(node)) found.push(node);
      for (const child of Object.values(node)) stack.push(child);
    }
  }
  return found;
};

export const metricsOf = (input: Record<string, number | undefined>) =>
  Object.fromEntries(Object.entries(input).filter((entry): entry is [string, number] => entry[1] !== undefined));

export const queriesFor = (niche: NicheProfile, max: number): { keywords: string[]; hashtags: string[] } => {
  const keywords = niche.keywords.slice(0, max);
  const hashtags = niche.hashtags.slice(0, Math.max(1, max - keywords.length));
  return { keywords, hashtags };
};

export const finalize = (
  candidates: readonly unknown[],
  rawCount: number,
  limit: number,
): { posts: Post[]; invalidCount: number } => {
  const seen = new Set<string>();
  const posts: Post[] = [];
  let invalid = rawCount - candidates.length;
  for (const candidate of candidates) {
    const parsed = PostSchema.safeParse(candidate);
    if (!parsed.success) {
      invalid++;
      continue;
    }
    const key = `${parsed.data.platform}:${parsed.data.externalId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    posts.push(parsed.data);
  }
  return { posts: posts.slice(0, limit), invalidCount: Math.max(0, invalid) };
};

export const statusFor = (posts: number, invalid: number): CollectorStatus =>
  posts === 0 && invalid > 0 ? "layout_changed" : "ok";

export const failedBatch = (error: unknown, status: CollectorStatus = "failed"): CollectedBatch => ({
  status,
  posts: [],
  invalidCount: 0,
  error: error instanceof Error ? error.message : String(error),
});

export const guard = async (run: () => Promise<CollectedBatch>): Promise<CollectedBatch> => {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ScraplingError) return failedBatch(error);
    return failedBatch(error);
  }
};

export const looksLikeAuthWall = (content: string, markers: readonly string[]): boolean => {
  const lower = content.toLowerCase();
  return markers.some((m) => lower.includes(m.toLowerCase()));
};

export const parseRelativeAge = (text: string, now: Date): Date | undefined => {
  const match = /(\d+)\s*(mo|yr|y|w|d|h|m)\b/i.exec(text);
  if (!match) return undefined;
  const value = Number(match[1]);
  const unit = (match[2] ?? "").toLowerCase();
  const hours: Record<string, number> = { m: 1 / 60, h: 1, d: 24, w: 168, mo: 720, y: 8760, yr: 8760 };
  const perUnit = hours[unit];
  return perUnit === undefined ? undefined : new Date(now.getTime() - value * perUnit * 3_600_000);
};
