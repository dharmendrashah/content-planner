import { renderGuide } from "@/lib/mcp/guide";
import { getWebEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

export function GET(): Response {
  const endpoint = new URL("/api/mcp", getWebEnv().PUBLIC_URL).toString();
  return new Response(renderGuide(endpoint), {
    headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": 'attachment; filename="mcp.txt"' },
  });
}
