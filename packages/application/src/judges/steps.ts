import type { Brief, NicheProfile, Platform, PostFormat, Sample } from "@planner/domain";
import type { Candidate } from "../rank-posts";
import type { StoredPost } from "../ports";
import type { LlmJudge } from "./llm-judge";
import type { JudgeReport } from "./report";

const excerpt = (post: StoredPost, n = 360): string =>
  `- @${post.authorHandle} | ${post.mediaType} | posted ${post.postedAt.toISOString().slice(0, 10)} | ${JSON.stringify(post.metrics)}\n  ${post.text.replace(/\s+/g, " ").slice(0, n)}`;

export const judgeNiche = (judge: LlmJudge, business: string, profile: NicheProfile): Promise<JudgeReport> =>
  judge.evaluate({
    step: "niche profile",
    subject: "expanded niche",
    criteria: [
      "Keywords are phrases the buyer or practitioner actually searches or posts about. Generic words like 'marketing' or 'growth' count against it.",
      "Hashtags and subreddits are real places where this audience talks, and they are active.",
      "No keyword is a word that means something else in a different field. Single words like 'outbound' or 'clay' fail unless paired with context.",
      "The audience is specific: a role and a company type, not 'business owners'.",
      "Voice notes work as writing instructions, not adjectives.",
      "It covers every channel the business actually sells, not only one.",
    ],
    material: `Business: ${business}\n\nExpanded profile:\n${JSON.stringify(profile, null, 2)}`,
  });

export const judgeCollection = (
  judge: LlmJudge,
  niche: NicheProfile,
  platform: Platform,
  sample: readonly StoredPost[],
): Promise<JudgeReport> =>
  judge.evaluate({
    step: "collection",
    subject: platform,
    criteria: [
      "Most sampled posts are genuinely about the niche, not just sharing a keyword by accident.",
      "The posts show how practitioners actually talk, with real tactics or takes, rather than spam, job ads or pure self-promotion.",
      "The mix is useful for finding a pattern worth recreating: a range of formats and hooks, not one repeated template.",
      "Engagement numbers look plausible for the platform.",
    ],
    material: `Niche: ${niche.description}\nAudience: ${niche.audience}\n\nSample of ${sample.length} collected ${platform} posts:\n${sample.map((p) => excerpt(p)).join("\n")}`,
  });

export const judgeRanking = (
  judge: LlmJudge,
  niche: NicheProfile,
  platform: Platform,
  finalists: readonly Candidate[],
): Promise<JudgeReport> =>
  judge.evaluate({
    step: "ranking",
    subject: platform,
    criteria: [
      "The top finalist is a strong choice to recreate today: a clear mechanism explains why it spread.",
      "The business can remake the pattern truthfully with its own experience, without a celebrity audience or invented proof.",
      "The finalists are ordered sensibly: the first is better than the last for this business.",
      "None is engagement bait, a giveaway, a pod-boosted post or an off-niche outlier.",
    ],
    material: `Niche: ${niche.description}\nAudience: ${niche.audience}\n\nFinalists in rank order:\n${finalists.map((c, i) => `#${i + 1} (score ${c.score.toFixed(2)})\n${excerpt(c.post, 700)}`).join("\n")}`,
  });

export const judgeBrief = (
  judge: LlmJudge,
  input: { niche: NicheProfile; platform: Platform; format: PostFormat; source: StoredPost; brief: Brief; ruleProblems: readonly string[] },
): Promise<JudgeReport> =>
  judge.evaluate({
    step: "brief",
    subject: `${input.platform} ${input.format}`,
    criteria: [
      "The hook would stop a scroll in the first line or two seconds. It is specific, with a number, a stake or a surprise.",
      "It speaks to this audience's actual problem and the business could credibly say it.",
      "It recreates the pattern that made the source work, but the wording and the story are the creator's own.",
      "The creator can post or record it today: concrete beats and no missing assets. At most one clearly marked placeholder for a real figure is acceptable. More than one means it is not ready.",
      "It contains no invented results. The only facts supplied about the creator are in the business description. A claim like 'we ran', 'our clients' or 'I tracked' with a figure is fabricated.",
      "It follows the platform's native format and length.",
      "The hook's promise matches what the script or post delivers, and anything shown or read out (a prompt, template, example message) is written out in full.",
      "It reads like a practitioner wrote it. No AI-sounding phrasing, no filler, no engagement bait.",
    ],
    material: [
      `Facts supplied about the creator (the only ones): ${input.niche.description}`,
      `Audience: ${input.niche.audience}`,
      `Voice: ${input.niche.voiceNotes}`,
      `Source post that worked (@${input.source.authorHandle}, ${JSON.stringify(input.source.metrics)}):\n${input.source.text.slice(0, 900)}`,
      `Brief under review:\n${JSON.stringify(input.brief, null, 2)}`,
      input.ruleProblems.length > 0 ? `Automatic checks already flagged:\n${input.ruleProblems.map((p) => `- ${p}`).join("\n")}` : "Automatic checks found no problems.",
    ].join("\n\n"),
  });

export const judgeRelevanceFilter = (
  judge: LlmJudge,
  niche: NicheProfile,
  platform: Platform,
  kept: readonly StoredPost[],
  dropped: readonly { post: StoredPost; reason: string }[],
): Promise<JudgeReport> =>
  judge.evaluate({
    step: "relevance filter",
    subject: platform,
    criteria: [
      "Posts that were kept are genuinely about the niche and useful to this audience.",
      "Posts that were dropped really were off-niche, bait or self-promotion. Wrongly dropping a strong on-niche post counts against it.",
      "The stated reasons for dropping are accurate and specific.",
    ],
    material: `Niche: ${niche.description}\nAudience: ${niche.audience}\n\nKEPT (${kept.length} total, sample):\n${kept.slice(0, 6).map((p) => excerpt(p, 260)).join("\n")}\n\nDROPPED (${dropped.length} total, sample):\n${dropped.slice(0, 8).map((d) => `${excerpt(d.post, 220)}\n  reason given: ${d.reason}`).join("\n")}`,
  });

export const judgeSamples = (
  judge: LlmJudge,
  input: { niche: NicheProfile; platform: Platform; source: StoredPost; samples: readonly Sample[] },
): Promise<JudgeReport> =>
  judge.evaluate({
    step: "sample posts",
    subject: input.platform,
    criteria: [
      "Each post is ready to paste: complete, in the platform's native shape and length, with nothing left to draft.",
      "Each opening line would stop a scroll and is specific, with a number, a stake or a surprise.",
      "The posts use clearly different angles and different openings. Five rewordings of one idea fail.",
      "Each recreates the pattern that made the source work, with its own wording, story and example.",
      "None states a result, customer or experience as the founder's own. The only facts about the founder are in the business description.",
      "No price, cost, volume or percentage appears unless it is a well-known platform limit. Reusing the source post's figures also fails. An invented figure presented as fact is a fabrication.",
      "They are accurate, useful to a practitioner in this audience, and sound like a person wrote them. No AI-sounding phrasing, filler or engagement bait.",
    ],
    material: [
      `Facts supplied about the founder (the only ones): ${input.niche.description}`,
      `Audience: ${input.niche.audience}`,
      `Voice: ${input.niche.voiceNotes}`,
      `Source post that worked (@${input.source.authorHandle}, ${JSON.stringify(input.source.metrics)}):\n${input.source.text.slice(0, 900)}`,
      `Sample posts under review:\n${input.samples.map((s, i) => `--- ${i + 1}. ${s.angle}\n${s.text}`).join("\n")}`,
    ].join("\n\n"),
  });
