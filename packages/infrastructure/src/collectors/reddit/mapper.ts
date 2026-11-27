import type { MediaType } from "@planner/domain";
import { isRecord, metricsOf, num, pick, str } from "../shared";

const mediaTypeOf = (data: Record<string, unknown>): MediaType => {
  if (data["is_video"] === true) return "video";
  if (pick(data, "post_hint") === "image") return "image";
  if (data["is_self"] === true) return "text";
  return "link";
};

export const extractListingChildren = (payload: unknown): unknown[] => {
  const children = pick(payload, "data", "children");
  return Array.isArray(children) ? children : [];
};

export const mapRedditChild = (child: unknown): Record<string, unknown> | null => {
  const data = pick(child, "data");
  if (!isRecord(data)) return null;
  if (data["over_18"] === true || data["stickied"] === true) return null;

  const id = str(data["id"]);
  const permalink = str(data["permalink"]);
  const created = num(data["created_utc"]);
  const title = str(data["title"]) ?? "";
  const body = str(data["selftext"]) ?? "";

  return {
    platform: "reddit",
    source: "collected",
    externalId: id,
    url: permalink ? `https://www.reddit.com${permalink}` : undefined,
    authorHandle: str(data["author"]),
    text: [title, body].filter((s) => s.length > 0).join("\n\n"),
    mediaType: mediaTypeOf(data),
    postedAt: created === undefined ? undefined : new Date(created * 1000),
    metrics: metricsOf({ likes: num(data["ups"]), comments: num(data["num_comments"]), shares: num(data["num_crossposts"]) }),
  };
};
