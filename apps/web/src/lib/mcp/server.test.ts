import { describe, expect, it } from "vitest";
import { InvalidPostUrlError } from "@planner/application";
import type { Task } from "@planner/domain";
import { handleMcpRequest, type JsonRpcResponse } from "./server";
import { TOOLS, type McpDeps } from "./tools";

const brief = {
  hook: "h",
  structure: [{ beat: "b", note: "n" }],
  whatToChange: ["c"],
  caption: "cap",
  suggestedPostTime: "Tue",
  metricToWatch: "saves",
  inspiration: { url: "https://example.com/p1", authorHandle: "someone" },
};
const task = (over: Partial<Task> = {}): Task => ({
  id: "t1",
  date: "2026-11-29",
  platform: "linkedin",
  format: "text_post",
  sourcePostId: "p1",
  brief,
  status: "pending",
  playbookId: null,
  publishedPostId: null,
  skipReason: null,
  ...over,
});

const deps = (over: Partial<McpDeps> = {}): McpDeps => ({
  today: () => "2026-11-29",
  tasks: { listByDate: (d) => Promise.resolve(d === "2026-11-29" ? [task()] : []), findById: (id) => Promise.resolve(id === "t1" ? task() : null), listRecent: () => Promise.resolve([task()]) },
  sources: { findById: () => Promise.resolve(null) },
  analyses: { find: () => Promise.resolve(null) },
  niche: { getApproved: () => Promise.resolve(null) },
  agent: {
    findSimilarPosts: () => Promise.resolve([]),
    getTrending: () => Promise.resolve([]),
    getOutcomes: () => Promise.resolve([]),
    getPlaybook: () => Promise.resolve("rules"),
  },
  recordPostedLink: { execute: () => Promise.resolve() },
  skipTask: { execute: () => Promise.resolve() },
  now: () => new Date("2026-11-29T10:00:00Z"),
  ...over,
});

const call = async (body: unknown, d: McpDeps = deps()): Promise<JsonRpcResponse | JsonRpcResponse[] | null> => await handleMcpRequest(body, d);
const rpc = (method: string, params?: unknown, id: number | string | null = 1) => ({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
const single = async (body: unknown, d?: McpDeps): Promise<JsonRpcResponse> => (await call(body, d)) as JsonRpcResponse;
const textOf = (r: JsonRpcResponse): string => ((r as { result: { content: { text: string }[] } }).result.content[0] as { text: string }).text;

describe("handleMcpRequest", () => {
  it("answers initialize with its tools capability and the version the client asked for", async () => {
    const r = await single(rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "x", version: "1" } }));
    expect(r).toMatchObject({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "daybook" } } });
  });

  it("falls back to its own version when the client asks for one it does not know", async () => {
    const r = await single(rpc("initialize", { protocolVersion: "1999-01-01" }));
    expect((r as { result: { protocolVersion: string } }).result.protocolVersion).toBe("2025-06-18");
  });

  it("says nothing back to a notification", async () => {
    expect(await call({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
  });

  it("answers ping", async () => {
    expect(await single(rpc("ping"))).toMatchObject({ result: {} });
  });

  it("lists every tool with a description and an object schema", async () => {
    const r = await single(rpc("tools/list"));
    const tools = (r as { result: { tools: { name: string; description: string; inputSchema: { type: string; $schema?: string } }[] } }).result.tools;
    expect(tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
    expect(tools.length).toBeGreaterThanOrEqual(8);
    for (const t of tools) {
      expect(t.description.length).toBeGreaterThan(20);
      expect(t.inputSchema.type).toBe("object");
      expect(t.inputSchema.$schema).toBeUndefined();
    }
  });

  it("runs a tool and returns its result as JSON text", async () => {
    const r = await single(rpc("tools/call", { name: "get_today_tasks", arguments: {} }));
    const out = JSON.parse(textOf(r)) as { date: string; tasks: { id: string; platform: string }[] };
    expect(out.date).toBe("2026-11-29");
    expect(out.tasks).toMatchObject([{ id: "t1", platform: "linkedin" }]);
  });

  it("checks arguments, and reports a mistake as a tool error the assistant can read", async () => {
    const r = await single(rpc("tools/call", { name: "get_task", arguments: {} }));
    expect(r).toMatchObject({ result: { isError: true } });
    expect(textOf(r)).toMatch(/taskId/);
  });

  it("reports a task that is not found, and a known failure in plain words", async () => {
    expect(textOf(await single(rpc("tools/call", { name: "get_task", arguments: { taskId: "nope" } })))).toMatch(/not found/i);
    const failing = deps({ recordPostedLink: { execute: () => Promise.reject(new InvalidPostUrlError("linkedin")) } });
    const r = await single(rpc("tools/call", { name: "record_posted_link", arguments: { taskId: "t1", url: "https://example.com" } }), failing);
    expect(r).toMatchObject({ result: { isError: true } });
    expect(textOf(r)).toContain("not a linkedin URL");
  });

  it("does not leak an unexpected failure", async () => {
    const broken = deps({ agent: { ...deps().agent, getPlaybook: () => Promise.reject(new Error("password=hunter2 at db.internal")) } });
    const r = await single(rpc("tools/call", { name: "get_playbook", arguments: {} }), broken);
    expect(r).toMatchObject({ result: { isError: true } });
    expect(textOf(r)).not.toContain("hunter2");
  });

  it("refuses an unknown tool and an unknown method with JSON-RPC errors", async () => {
    expect(await single(rpc("tools/call", { name: "drop_tables", arguments: {} }))).toMatchObject({ error: { code: -32602 } });
    expect(await single(rpc("resources/list"))).toMatchObject({ error: { code: -32601 } });
  });

  it("rejects something that is not JSON-RPC, and handles a batch", async () => {
    expect(await single({ hello: "world" })).toMatchObject({ error: { code: -32600 }, id: null });
    const batch = (await call([rpc("ping", undefined, 1), rpc("ping", undefined, 2)])) as JsonRpcResponse[];
    expect(batch.map((b) => b.id)).toEqual([1, 2]);
  });

  it("lets only the write tools change anything, and marks the rest read-only", () => {
    const writers = TOOLS.filter((t) => !t.readOnly).map((t) => t.name).sort();
    expect(writers).toEqual(["record_posted_link", "skip_task"]);
  });
});
