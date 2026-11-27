import { findAll, isRecord, metricsOf, num, pick, str, type Json } from "../shared";

const looksLikeVideo = (node: Json): boolean =>
  str(node["id"]) !== undefined && isRecord(node["stats"]) && isRecord(node["author"]);

export const findTikTokItems = (payload: unknown): Json[] => findAll(payload, looksLikeVideo);

export const mapTikTokItem = (item: Json): Record<string, unknown> => {
  const id = str(item["id"]);
  const handle = str(pick(item, "author", "uniqueId"));
  const created = num(item["createTime"]);
  return {
    platform: "tiktok",
    source: "collected",
    externalId: id,
    url: id && handle ? `https://www.tiktok.com/@${handle}/video/${id}` : undefined,
    authorHandle: handle,
    authorFollowers: num(pick(item, "authorStats", "followerCount")),
    text: str(item["desc"]) ?? "",
    mediaType: "video",
    postedAt: created === undefined ? undefined : new Date(created * 1000),
    metrics: metricsOf({
      views: num(pick(item, "stats", "playCount")),
      likes: num(pick(item, "stats", "diggCount")),
      comments: num(pick(item, "stats", "commentCount")),
      shares: num(pick(item, "stats", "shareCount")),
      saves: num(pick(item, "stats", "collectCount")),
    }),
  };
};
