const FIRST_PERSON = /\b(we|i|our|my|we've|i've|we'd|i'd)\b/i;
const RESULT_VERB =
  /\b(ran|run|tracked|sent|booked|moved|hit|grew|saw|closed|generated|doubled|tripled|cut|lifted|improved|reached|got|built|scaled|tested|spent|made|saved|dropped|fell|collapsed|recovered|burned|burnt|cleared|landed|won|lost|migrated|rebuilt|capped|reduced|raised|increased|crossed|surpassed)\b/i;
const FIGURE = /[$€£]\s?\d|\d\s?%|\d[\d,.]*\s?(k|m|x|calls|emails|leads|meetings|clients|domains|inboxes|replies|days|weeks|months)\b|\b\d{2,}\b/i;

const withoutPlaceholders = (text: string): string => text.replace(/\[[^\]]*\]/g, " ");

const sentences = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

/** Sentences that present a result, figure or experience as the writer's own. Placeholders in [brackets] do not count. */
export const unsupportedClaims = (text: string): string[] =>
  sentences(withoutPlaceholders(text)).filter((s) => FIRST_PERSON.test(s) && RESULT_VERB.test(s) && FIGURE.test(s));

const PERCENT = /\d[\d.,]*\s?%/;
const EFFECT = /\b(higher|lower|more|fewer|less|better|worse|increase[sd]?|boost(?:s|ed)?|lift(?:s|ed)?|improv\w*|faster|slower|uplift|gains?|drops?|reduces?|cuts?)\b/i;
const SHARE_OF = /\d\s?%\s+of\b|\b(?:up to|nearly|about|roughly|around|over|more than|almost)\s+\d[\d.,]*\s?%/i;
const STUDY = /\b(studies show|research shows|data shows|according to|on average|statistically|(?:\d+|nine|eight|seven|six) (?:out of|in) (?:10|ten))\b/i;

/** Sentences that quote a statistic as fact, such as "gets 40% higher reply rates". Thresholds like "under 2% bounces" are fine. */
export const unsourcedStatistics = (text: string): string[] =>
  sentences(withoutPlaceholders(text)).filter((s) => (PERCENT.test(s) && (EFFECT.test(s) || SHARE_OF.test(s))) || STUDY.test(s));

const BIG_FIGURE = /[$€£]\s?\d[\d,.]*[km]?|\b\d{1,3}(?:,\d{3})+\b|\b\d{3,}\b/g;

/** Specific figures in a text: money, numbers with thousands separators, and numbers of three or more digits. */
export const specificFigures = (text: string): string[] =>
  [...new Set((text.match(BIG_FIGURE) ?? []).map((f) => f.replace(/[,\s]/g, "").toLowerCase()))];

const SALES_CTA = [
  /\bbook (?:an? )?(?:free |quick |intro |discovery |strategy )*(?:call|demo|meeting)\b/i,
  /\bapply to work with (?:us|me)\b/i,
  /\bhave us (?:run|do|build|handle)\b/i,
  /(?<!apply to )\bwork with (?:us|me|my team)\b/i,
  /\b(?:done[- ]for[- ]you|dfy)\b/i,
  /\bwe (?:book|build|run|handle) [^.\n]{0,40}\b(?:for you|for clients)\b/i,
  /\b(?:join|get access to) (?:my|our) (?:community|cohort|course|masterclass|waitlist)\b/i,
  /\bfree (?:audit|strategy call|consultation)\b/i,
];

/** How many distinct sales calls to action the text contains. A post that teaches and also sells still counts. */
export const salesCtaCount = (text: string): number => SALES_CTA.filter((pattern) => pattern.test(text)).length;
