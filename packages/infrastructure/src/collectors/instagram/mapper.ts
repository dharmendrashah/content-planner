import type { MediaType } from "@planner/domain";
import { findAll, metricsOf, num, pick, str, type Json } from "../shared";

const looksLikeMedia = (node: Json): boolean =>
  str(node["code"]) !== undefined && num(node["taken_at"]) !== undefined && (num(node["like_count"]) !== undefined || num(node["play_count"]) !== undefined);

export const findInstagramMedia = (payload: unknown): Json[] => findAll(payload, looksLikeMedia);

const mediaTypeOf = (node: Json): MediaType => {
  if (str(node["product_type"]) === "clips" || num(node["media_type"]) === 2) return "video";
  if (num(node["media_type"]) === 8) return "carousel";
  return "image";
};

export const mapInstagramMedia = (node: Json): Record<string, unknown> => {
  const code = str(node["code"]);
  const type = mediaTypeOf(node);
  const taken = num(node["taken_at"]);
  return {
    platform: "instagram",
    source: "collected",
    externalId: code,
    url: code ? `https://www.instagram.com/${type === "video" ? "reel" : "p"}/${code}/` : undefined,
    authorHandle: str(pick(node, "user", "username")) ?? str(pick(node, "owner", "username")),
    authorFollowers: num(pick(node, "user", "follower_count")),
    text: str(pick(node, "caption", "text")) ?? "",
    mediaType: type,
    postedAt: taken === undefined ? undefined : new Date(taken * 1000),
    metrics: metricsOf({
      views: num(node["play_count"]) ?? num(node["view_count"]),
      likes: num(node["like_count"]),
      comments: num(node["comment_count"]),
      shares: num(node["reshare_count"]),
    }),
  };
};
