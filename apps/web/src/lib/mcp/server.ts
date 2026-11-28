import { z } from "zod";
import { TOOLS, isKnownToolError, type McpDeps } from "./tools";

/** The protocol versions this server can speak. It answers with the one the client asked for when it knows it. */
const SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;

type Id = number | string | null;

export type JsonRpcResponse =
  | { readonly jsonrpc: "2.0"; readonly id: Id; readonly result: unknown }
  | { readonly jsonrpc: "2.0"; readonly id: Id; readonly error: { readonly code: number; readonly message: string } };

const RequestSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string(),
  params: z.unknown().optional(),
});

const ok = (id: Id, result: unknown): JsonRpcResponse => ({ jsonrpc: "2.0", id, result });
const fail = (id: Id, code: number, message: string): JsonRpcResponse => ({ jsonrpc: "2.0", id, error: { code, message } });

const toolList = () =>
  TOOLS.map((tool) => {
    const inputSchema = z.toJSONSchema(tool.schema, { io: "input" }) as Record<string, unknown>;
    delete inputSchema["$schema"];
    return { name: tool.name, description: tool.description, inputSchema, annotations: { readOnlyHint: tool.readOnly, destructiveHint: false, openWorldHint: false } };
  });

const textResult = (value: unknown, isError = false) => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }],
  ...(isError ? { isError: true } : {}),
});

const callTool = async (params: unknown, deps: McpDeps): Promise<{ result: unknown } | { error: string }> => {
  const parsed = z.object({ name: z.string(), arguments: z.record(z.string(), z.unknown()).optional() }).safeParse(params);
  if (!parsed.success) return { error: "tools/call needs a tool name." };
  const tool = TOOLS.find((t) => t.name === parsed.data.name);
  if (!tool) return { error: `Unknown tool: ${parsed.data.name}` };

  const args = tool.schema.safeParse(parsed.data.arguments ?? {});
  if (!args.success) {
    return { result: textResult(`Invalid arguments: ${args.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}`, true) };
  }
  try {
    return { result: textResult(await tool.run(args.data, deps)) };
  } catch (error) {
    if (isKnownToolError(error)) return { result: textResult(error.message, true) };
    console.error(`mcp tool ${tool.name} failed`, error);
    return { result: textResult("Something went wrong on the server. Try again later.", true) };
  }
};

const handleOne = async (message: unknown, deps: McpDeps): Promise<JsonRpcResponse | null> => {
  const request = RequestSchema.safeParse(message);
  if (!request.success) return fail(null, -32600, "That is not a JSON-RPC 2.0 request.");
  const { id, method, params } = request.data;
  const isNotification = id === undefined;
  const answer = (result: unknown): JsonRpcResponse | null => (isNotification ? null : ok(id, result));

  switch (method) {
    case "initialize": {
      const asked = (params as { protocolVersion?: unknown } | undefined)?.protocolVersion;
      const version = SUPPORTED_VERSIONS.find((v) => v === asked) ?? SUPPORTED_VERSIONS[0];
      return answer({ protocolVersion: version, capabilities: { tools: {} }, serverInfo: { name: "daybook", version: "1.0.0" } });
    }
    case "ping":
      return answer({});
    case "tools/list":
      return answer({ tools: toolList() });
    case "tools/call": {
      const outcome = await callTool(params, deps);
      if (isNotification) return null;
      return "error" in outcome ? fail(id, -32602, outcome.error) : ok(id, outcome.result);
    }
    default:
      // Notifications such as notifications/initialized need no reply.
      return isNotification ? null : fail(id, -32601, `Method not found: ${method}`);
  }
};

/** Handles one JSON-RPC message or a batch. Null means there is nothing to send back (a notification). */
export const handleMcpRequest = async (body: unknown, deps: McpDeps): Promise<JsonRpcResponse | JsonRpcResponse[] | null> => {
  if (Array.isArray(body)) {
    if (body.length === 0) return fail(null, -32600, "An empty batch.");
    const replies = (await Promise.all(body.map((m) => handleOne(m, deps)))).filter((r): r is JsonRpcResponse => r !== null);
    return replies.length > 0 ? replies : null;
  }
  return await handleOne(body, deps);
};
