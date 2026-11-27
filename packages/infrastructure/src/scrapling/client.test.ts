import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ScraplingMcpClient } from "./client";
import { ScraplingError } from "./types";

const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });

const startServer = async (handlers: { onCall: (name: string, args: unknown) => void; failOn?: string }) => {
  const server = new McpServer({ name: "fake-scrapling", version: "1.0.0" });
  const register = (name: string, shape: z.ZodRawShape, reply: (args: Record<string, unknown>) => unknown) =>
    server.registerTool(name, { inputSchema: shape }, (args: Record<string, unknown>) => {
      handlers.onCall(name, args);
      if (handlers.failOn === name) return { isError: true, content: [{ type: "text" as const, text: "boom" }] };
      return json(reply(args));
    });

  register("make_request", { url: z.string(), extraction_type: z.string().optional(), main_content_only: z.boolean().optional(), headers: z.record(z.string(), z.string()).optional() }, (a) => ({
    status: 200,
    content: ['{"ok":true}'],
    url: a["url"],
  }));
  register("browser_open", { headless: z.boolean().optional() }, () => ({ session_id: "s1", session_type: "stealthy" }));
  register("browser_load_state", { session_id: z.string(), path: z.string() }, () => "State loaded.");
  register("browser_fetch", { url: z.string(), session_id: z.string(), extraction_type: z.string().optional(), main_content_only: z.boolean().optional(), network_idle: z.boolean().optional(), wait_selector: z.string().optional(), wait: z.number().optional() }, (a) => ({
    status: 200,
    content: ["<html></html>"],
    url: a["url"],
  }));
  register("browser_network_requests", { session_id: z.string(), url_pattern: z.string().optional(), include_static: z.boolean().optional(), limit: z.number().optional() }, () => ({
    requests: [
      { id: 1, url: "https://x.com/i/api/graphql/SearchTimeline", status: 200 },
      { id: 2, url: "https://x.com/i/api/graphql/Broken", status: 200 },
    ],
    next_cursor: 2,
    has_more: false,
    dropped_count: 0,
  }));
  register("browser_network_request", { session_id: z.string(), request_id: z.number(), part: z.string() }, (a) => ({
    request_id: a["request_id"],
    part: "response_body",
    data: a["request_id"] === 1 ? '{"data":{"items":[1,2]}}' : "<html>not json</html>",
  }));
  register("close_session", { session_id: z.string() }, (a) => ({ session_id: a["session_id"], message: "closed" }));

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientTransport);
  return new ScraplingMcpClient(client);
};

describe("ScraplingMcpClient", () => {
  it("httpGet calls make_request and returns the joined body", async () => {
    const calls: [string, unknown][] = [];
    const scraper = await startServer({ onCall: (n, a) => calls.push([n, a]) });
    const result = await scraper.httpGet("https://reddit.com/r/x/top.json", { "user-agent": "planner" });
    expect(result).toEqual({ status: 200, body: '{"ok":true}' });
    expect(calls[0]?.[0]).toBe("make_request");
    expect(calls[0]?.[1]).toMatchObject({ url: "https://reddit.com/r/x/top.json", headers: { "user-agent": "planner" } });
  });

  it("withBrowser opens, loads state, runs, and always closes the session", async () => {
    const names: string[] = [];
    const scraper = await startServer({ onCall: (n) => names.push(n) });
    const page = await scraper.withBrowser((session) => session.visit("https://x.com/search?q=ai"), { stateFile: "state/x.json" });
    expect(page.status).toBe(200);
    expect(names).toEqual(["browser_open", "browser_load_state", "browser_fetch", "close_session"]);
  });

  it("closes the session even when the callback throws", async () => {
    const names: string[] = [];
    const scraper = await startServer({ onCall: (n) => names.push(n) });
    await expect(scraper.withBrowser(() => Promise.reject(new Error("callback failed")))).rejects.toThrow("callback failed");
    expect(names.at(-1)).toBe("close_session");
  });

  it("capturedJson returns parsed JSON bodies and skips non-JSON ones", async () => {
    const scraper = await startServer({ onCall: () => undefined });
    const captured = await scraper.withBrowser((s) => s.capturedJson("graphql"));
    expect(captured).toHaveLength(1);
    expect(captured[0]?.json).toEqual({ data: { items: [1, 2] } });
  });

  it("turns a tool error into a ScraplingError", async () => {
    const scraper = await startServer({ onCall: () => undefined, failOn: "make_request" });
    await expect(scraper.httpGet("https://example.com")).rejects.toBeInstanceOf(ScraplingError);
  });
});
