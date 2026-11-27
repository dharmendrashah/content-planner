import {
  type Brief,
  type Sample,
  type Platform,
  type PostFormat,
  longestSharedWordRun,
  slopFindings,
  specificFigures,
  unsourcedStatistics,
  unsupportedClaims,
} from "@planner/domain";
import type { StoredPost } from "../ports";
import { type RuleCheck, rulesReport } from "./report";

const DAY_MS = 86_400_000;

export interface CollectionStats {
  readonly platform: Platform;
  readonly posts: readonly StoredPost[];
  readonly invalidCount: number;
  readonly now: Date;
  readonly minPosts: number;
}

export const checkCollection = (stats: CollectionStats) => {
  const { posts, invalidCount, now, minPosts } = stats;
  const total = posts.length + invalidCount;
  const fresh = posts.filter((p) => now.getTime() - p.postedAt.getTime() <= 14 * DAY_MS).length;
  const withMetrics = posts.filter((p) => Object.values(p.metrics).some((v) => typeof v === "number" && v > 0)).length;
  const withText = posts.filter((p) => p.text.trim().length >= 20).length;
  const share = (n: number): number => (posts.length === 0 ? 0 : n / posts.length);
  const pct = (n: number): string => `${Math.round(share(n) * 100)}%`;

  const checks: RuleCheck[] = [
    { name: "enough posts", pass: posts.length >= minPosts, detail: `${posts.length} collected, need ${minPosts}` },
    { name: "schema valid", pass: total === 0 || invalidCount / total <= 0.2, detail: `${invalidCount} of ${total} rejected` },
    { name: "recent", pass: share(fresh) >= 0.5, detail: `${pct(fresh)} posted in the last 14 days` },
    { name: "has engagement numbers", pass: share(withMetrics) >= 0.8, detail: `${pct(withMetrics)} carry non-zero metrics` },
    { name: "has readable text", pass: share(withText) >= 0.7, detail: `${pct(withText)} have 20+ characters of text` },
    { name: "no duplicate ids", pass: new Set(posts.map((p) => p.externalId)).size === posts.length, detail: "ids are unique" },
  ];
  return rulesReport("collection", stats.platform, checks);
};

export const checkRanking = (platform: Platform, ranked: readonly { post: StoredPost; score: number }[]) => {
  const sorted = ranked.every((r, i) => i === 0 || (ranked[i - 1]?.score ?? 0) >= r.score);
  const checks: RuleCheck[] = [
    { name: "has finalists", pass: ranked.length > 0, detail: `${ranked.length} finalists` },
    { name: "sorted by score", pass: sorted, detail: "scores never increase down the list" },
    { name: "unique authors", pass: new Set(ranked.map((r) => r.post.authorHandle)).size === ranked.length, detail: "no author appears twice" },
  ];
  return rulesReport("ranking", platform, checks);
};

const CAPTION_LIMIT: Partial<Record<Platform, number>> = { x: 280, threads: 500, linkedin: 3000, instagram: 2200, tiktok: 2200, youtube: 100, reddit: 300 };

export const briefText = (brief: Brief): string =>
  [brief.hook, brief.caption, brief.script ?? "", ...brief.structure.map((s) => s.note), ...brief.whatToChange].join("\n");

export interface BriefCheckInput {
  readonly brief: Brief;
  readonly platform: Platform;
  readonly format: PostFormat;
  readonly sourceTexts: readonly string[];
  readonly maxSharedWords: number;
}

export const checkBrief = (input: BriefCheckInput) => {
  const { brief, platform, format } = input;
  const shared = Math.max(0, ...input.sourceTexts.map((t) => longestSharedWordRun(briefText(brief), t)));
  const slop = slopFindings(briefText(brief));
  const claims = unsupportedClaims(briefText(brief));
  const limit = CAPTION_LIMIT[platform];
  const hookWords = brief.hook.trim().split(/\s+/).length;
  const needsScript = format === "short_video";

  const checks: RuleCheck[] = [
    { name: "original wording", pass: shared < input.maxSharedWords, detail: `longest run copied from the source is ${shared} words` },
    { name: "no AI tells", pass: slop.length === 0, detail: slop.length === 0 ? "no flagged phrases" : slop.map((s) => `${s.rule}: "${s.match}"`).join("; ") },
    { name: "no invented results", pass: claims.length === 0, detail: claims.length === 0 ? "no first-person results or figures" : `states results as the creator's own: ${claims.map((c) => `"${c.slice(0, 90)}"`).join("; ")}` },
    { name: "short hook", pass: hookWords <= 25, detail: `${hookWords} words` },
    { name: "caption fits the platform", pass: limit === undefined || brief.caption.length <= limit, detail: `${brief.caption.length} characters, limit ${limit ?? "none"}` },
    { name: "enough structure", pass: brief.structure.length >= 3, detail: `${brief.structure.length} beats` },
    { name: "video has script and shots", pass: !needsScript || (!!brief.script && (brief.shotList?.length ?? 0) >= 2), detail: needsScript ? "script and 2+ shots required" : "not a video" },
  ];
  return { report: rulesReport("brief rules", platform, checks), shared, slop };
};

export interface SampleSpec {
  readonly count: number;
  readonly min: number;
  readonly max: number;
}

export type SamplePlatform = "x" | "threads" | "reddit" | "linkedin";

export const SAMPLE_SPECS: Readonly<Record<SamplePlatform, SampleSpec>> = {
  x: { count: 5, min: 40, max: 280 },
  threads: { count: 5, min: 60, max: 500 },
  linkedin: { count: 4, min: 400, max: 3000 },
  reddit: { count: 4, min: 300, max: 1500 },
};

const REDDIT_TITLE_MAX = 300;
const LINK = /https?:\/\/\S+/i;

export interface SampleCheckInput {
  readonly platform: SamplePlatform;
  readonly samples: readonly Sample[];
  readonly sourceText: string;
  readonly maxSharedWords: number;
  /** Samples already accepted. New ones are also checked against these for repeats. */
  readonly existing?: readonly Sample[];
}

export interface SampleCheckResult {
  readonly clean: Sample[];
  readonly report: ReturnType<typeof rulesReport>;
}

const problemsFor = (sample: Sample, spec: SampleSpec, platform: SamplePlatform, sourceText: string, maxShared: number): string[] => {
  const text = sample.text.trim();
  const found: string[] = [];
  if (text.length > spec.max) found.push(`${text.length} characters, limit ${spec.max}`);
  if (text.length < spec.min) found.push(`${text.length} characters, too short, need at least ${spec.min}`);
  for (const f of slopFindings(text)) found.push(`AI tell (${f.rule}): "${f.match}"`);
  if (LINK.test(text)) found.push("contains a link");
  const hashtags = (text.match(/(^|\s)#\w+/g) ?? []).length;
  if (hashtags > 3) found.push(`${hashtags} hashtags, limit 3`);
  for (const claim of unsupportedClaims(text)) found.push(`states a result as the founder's own (invented): "${claim.slice(0, 80)}"`);
  for (const stat of unsourcedStatistics(text)) found.push(`quotes an unsourced statistic as fact: "${stat.slice(0, 80)}"`);
  const placeholders = (text.match(/\[[^\]]*\]/g) ?? []).length;
  if (placeholders > 1) found.push(`${placeholders} placeholders, limit 1`);
  const sourceFigures = new Set(specificFigures(sourceText));
  const reused = specificFigures(text).filter((f) => sourceFigures.has(f));
  if (reused.length > 0) found.push(`reuses the original's figures (${reused.join(", ")}). Use no specific prices, volumes or counts`);
  const shared = longestSharedWordRun(text, sourceText);
  if (shared >= maxShared) found.push(`copies ${shared} words in a row from the original`);
  if (platform === "reddit") {
    const [title = "", ...rest] = text.split(/\r?\n/);
    if (title.trim().length > REDDIT_TITLE_MAX) found.push(`title is ${title.trim().length} characters, limit ${REDDIT_TITLE_MAX}`);
    if (rest.join("\n").trim().length < 100) found.push("needs a title line, then a body of at least 100 characters");
  }
  return found;
};

/** Returns only the samples that pass every rule, plus a report naming what failed and why. */
export const checkSamples = (input: SampleCheckInput): SampleCheckResult => {
  const spec = SAMPLE_SPECS[input.platform];
  const accepted: Sample[] = [...(input.existing ?? [])];
  const clean: Sample[] = [];
  const checks: RuleCheck[] = [];

  input.samples.forEach((sample, i) => {
    const label = `sample ${i + 1} (${sample.angle})`;
    const problems = problemsFor(sample, spec, input.platform, input.sourceText, input.maxSharedWords);
    const questions = accepted.filter((a) => a.text.trim().endsWith("?")).length;
    if (sample.text.trim().endsWith("?") && questions >= 2) problems.push("too many posts end on a question: at most 2 per set");
    if (accepted.some((a) => a.angle.trim().toLowerCase() === sample.angle.trim().toLowerCase())) problems.push("angle is already used by another sample");
    const twin = accepted.find((a) => longestSharedWordRun(a.text, sample.text) >= input.maxSharedWords);
    if (twin) problems.push(`repeats the wording of the "${twin.angle}" sample`);
    if (problems.length === 0) {
      accepted.push(sample);
      clean.push(sample);
    }
    for (const detail of problems) checks.push({ name: label, pass: false, detail });
  });

  if (checks.length === 0) checks.push({ name: "samples", pass: true, detail: `${clean.length} clean` });
  return { clean, report: rulesReport("samples rules", input.platform, checks) };
};
