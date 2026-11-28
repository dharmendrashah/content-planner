import { google } from "@ai-sdk/google";
import { convertToModelMessages, createUIMessageStreamResponse, safeValidateUIMessages, stepCountIs, streamText, tool, toUIMessageStream } from "ai";
import { PlatformSchema } from "@planner/domain";
import type { UserServices } from "@planner/infrastructure";
import { z } from "zod";
import { generateSystemPrompt } from "@openuidev/lang-core";
import librarySpec from "@/lib/openui/library.spec.json";
import { findSession } from "@/lib/current-user";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_MESSAGES = 40;

const SYSTEM = generateSystemPrompt({
  library: librarySpec,
  promptOptions: {
    preamble:
      "You are the analyst inside Daybook, a tool that tells one creator which social post to recreate each day. Answer by writing OpenUI Lang only.",
    additionalRules: [
      "Use the tools to get facts. Never invent posts, authors, links or numbers.",
      "If a tool returns nothing, say what is missing and what would fill it, in a TextContent.",
      "Keep answers short. Plain sentences. No filler.",
    ],
  },
});

const createTools = (agentTools: UserServices["agentTools"]) => {
  return {
    findSimilarPosts: tool({
      description: "Find collected posts whose text is closest in meaning to the given text.",
      inputSchema: z.object({ text: z.string().min(3), platform: PlatformSchema.optional(), limit: z.number().int().min(1).max(10).optional() }),
      execute: (input) =>
        agentTools.findSimilarPosts({ text: input.text, ...(input.platform ? { platform: input.platform } : {}), ...(input.limit ? { limit: input.limit } : {}) }),
    }),
    getTrending: tool({
      description: "List the posts doing best this week on one platform, ranked.",
      inputSchema: z.object({ platform: PlatformSchema, limit: z.number().int().min(1).max(10).optional() }),
      execute: (input) => agentTools.getTrending({ platform: input.platform, ...(input.limit ? { limit: input.limit } : {}) }),
    }),
    getOutcomes: tool({
      description: "How the creator's own posts performed. lift is a log ratio against their median; exp(lift) is the multiple.",
      inputSchema: z.object({ sinceDays: z.number().int().min(1).max(365).optional() }),
      execute: (input) => agentTools.getOutcomes({ ...(input.sinceDays ? { sinceDays: input.sinceDays } : {}) }),
    }),
    getPlaybook: tool({
      description: "The current playbook of rules learned from the creator's results.",
      inputSchema: z.object({}),
      execute: () => agentTools.getPlaybook(),
    }),
  };
};

export async function POST(request: Request): Promise<Response> {
  const session = await findSession();
  if (!session) return Response.json({ error: "Not signed in" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { messages?: unknown } | null;
  const tools = createTools(session.services.agentTools);
  const validated = await safeValidateUIMessages({ messages: body?.messages });
  if (!validated.success || validated.data.length === 0 || validated.data.length > MAX_MESSAGES) {
    return Response.json({ error: "Send { messages: UIMessage[] } with between 1 and 40 messages." }, { status: 400 });
  }
  const messages = validated.data;

  const result = streamText({
    model: google(process.env["LLM_MODEL"] ?? "gemini-3.5-flash"),
    instructions: SYSTEM,
    messages: await convertToModelMessages(messages, { tools }),
    abortSignal: request.signal,
    stopWhen: stepCountIs(6),
    tools,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      originalMessages: messages,
      sendReasoning: true,
      onError: () => "The assistant could not answer. Try again.",
    }),
  });
}
