import { findAll, metricsOf, num, parseRelativeAge, pick, str, type Json } from "../shared";

const looksLikePost = (node: Json): boolean =>
  str(pick(node, "commentary", "text", "text")) !== undefined && str(node["entityUrn"] ?? node["updateUrn"]) !== undefined;

export const findLinkedInPosts = (payload: unknown): Json[] => findAll(payload, looksLikePost);

const activityId = (urn: string): string | undefined => /urn:li:(?:activity|ugcPost|share):(\d+)/.exec(urn)?.[1];

export const mapLinkedInPost = (node: Json, now: Date): Record<string, unknown> => {
  const urn = str(node["entityUrn"]) ?? str(node["updateUrn"]) ?? "";
  const id = activityId(urn);
  const age = str(pick(node, "actor", "subDescription", "text")) ?? "";
  const counts = pick(node, "socialDetail", "totalSocialActivityCounts");
  return {
    platform: "linkedin",
    source: "collected",
    externalId: id,
    url: id ? `https://www.linkedin.com/feed/update/urn:li:activity:${id}/` : undefined,
    authorHandle: str(pick(node, "actor", "name", "text")),
    text: str(pick(node, "commentary", "text", "text")) ?? "",
    mediaType: pick(node, "content") === undefined ? "text" : "image",
    postedAt: parseRelativeAge(age, now),
    metrics: metricsOf({
      likes: num(pick(counts, "numLikes")),
      comments: num(pick(counts, "numComments")),
      shares: num(pick(counts, "numShares")),
    }),
  };
};
