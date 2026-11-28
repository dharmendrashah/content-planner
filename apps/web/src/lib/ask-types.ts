import type { UIDataTypes, UIMessage } from "ai";
import type { Platform } from "@planner/domain";

/** The shapes of the assistant's tools, shared by the chat route and the chat UI. */
export type AskTools = {
  findSimilarPosts: { input: { text: string; platform?: Platform; limit?: number }; output: unknown };
  getTrending: { input: { platform: Platform; limit?: number }; output: unknown };
  getOutcomes: { input: { sinceDays?: number }; output: unknown };
  getPlaybook: { input: Record<string, never>; output: unknown };
};

export type AskMessage = UIMessage<unknown, UIDataTypes, AskTools>;
