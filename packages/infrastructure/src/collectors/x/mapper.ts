import { findAll, isRecord, metricsOf, num, pick, str, type Json } from "../shared";

const looksLikeTweet = (node: Json): boolean => isRecord(node["legacy"]) && str(pick(node, "legacy", "full_text")) !== undefined && str(node["rest_id"]) !== undefined;

export const findTweets = (payload: unknown): Json[] => findAll(payload, looksLikeTweet);

export const mapTweet = (tweet: Json): Record<string, unknown> => {
  const id = str(tweet["rest_id"]);
  const user = pick(tweet, "core", "user_results", "result");
  const handle = str(pick(user, "core", "screen_name")) ?? str(pick(user, "legacy", "screen_name"));
  const created = str(pick(tweet, "legacy", "created_at"));
  const date = created ? new Date(created) : undefined;
  const hasMedia = Array.isArray(pick(tweet, "legacy", "entities", "media"));

  return {
    platform: "x",
    source: "collected",
    externalId: id,
    url: id && handle ? `https://x.com/${handle}/status/${id}` : undefined,
    authorHandle: handle,
    authorFollowers: num(pick(user, "legacy", "followers_count")),
    text: str(pick(tweet, "legacy", "full_text")) ?? "",
    mediaType: hasMedia ? "image" : "text",
    postedAt: date && !Number.isNaN(date.getTime()) ? date : undefined,
    metrics: metricsOf({
      views: num(pick(tweet, "views", "count")),
      likes: num(pick(tweet, "legacy", "favorite_count")),
      comments: num(pick(tweet, "legacy", "reply_count")),
      shares: (num(pick(tweet, "legacy", "retweet_count")) ?? 0) + (num(pick(tweet, "legacy", "quote_count")) ?? 0),
      saves: num(pick(tweet, "legacy", "bookmark_count")),
    }),
  };
};
