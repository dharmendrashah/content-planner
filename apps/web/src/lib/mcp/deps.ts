import type { UserServices } from "@planner/infrastructure";
import { todayIn } from "@/lib/today";
import type { McpDeps } from "./tools";

/** Wires the tools to one user's services. Nothing here can reach another user's data. */
export const mcpDepsFor = (services: UserServices, timezone: string): McpDeps => ({
  today: () => todayIn(timezone),
  now: () => new Date(),
  tasks: services.repositories.tasks,
  sources: services.repositories.posts,
  analyses: services.repositories.analyses,
  niche: services.repositories.niche,
  agent: services.agentTools,
  recordPostedLink: services.recordPostedLink,
  skipTask: services.skipTask,
});
