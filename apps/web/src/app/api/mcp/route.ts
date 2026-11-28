import { handleMcpRequest } from "@/lib/mcp/server";
import { mcpDepsFor } from "@/lib/mcp/deps";
import { getServices } from "@/lib/services";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY_BYTES = 64 * 1024;

const unauthorized = (): Response =>
  Response.json({ error: "Missing or invalid token. Make one on the MCP page." }, { status: 401, headers: { "www-authenticate": 'Bearer realm="daybook"' } });

/** The MCP endpoint. A bearer token stands in for the sign-in cookie, and picks out whose data the tools see. */
export async function POST(request: Request): Promise<Response> {
  const header = request.headers.get("authorization") ?? "";
  const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1];
  if (!token) return unauthorized();

  const root = getServices();
  const userId = await root.apiTokens.authenticate(token);
  const user = userId ? await root.users.findById(userId) : null;
  if (!user || user.status !== "active") return unauthorized();

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return Response.json({ error: "That request is too large." }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "That is not valid JSON." } }, { status: 400 });
  }

  const reply = await handleMcpRequest(body, mcpDepsFor(root.forUser(user), user.timezone));
  return reply === null ? new Response(null, { status: 202 }) : Response.json(reply);
}

/** This server does not stream, so there is nothing to open with GET. */
export function GET(): Response {
  return new Response("Use POST with a JSON-RPC message.", { status: 405, headers: { allow: "POST" } });
}
