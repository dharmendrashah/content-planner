import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";
import {
  type BrowserOptions,
  type BrowserSession,
  type CapturedJson,
  type HttpResult,
  type PageResult,
  type Scraper,
  ScraplingError,
  type VisitOptions,
} from "./types";

export interface McpCaller {
  callTool(params: { name: string; arguments: Record<string, unknown> }): Promise<unknown>;
}

const ToolResultSchema = z.object({
  isError: z.boolean().optional(),
  structuredContent: z.record(z.string(), z.unknown()).optional(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })).default([]),
});

const ResponseSchema = z.object({ status: z.number(), content: z.array(z.string()), url: z.string() });
const SessionSchema = z.object({ session_id: z.string() });
const NetworkListSchema = z.object({
  requests: z.array(z.object({ id: z.number(), url: z.string(), status: z.number() })),
  next_cursor: z.number(),
  has_more: z.boolean(),
});
const NetworkRequestSchema = z.object({ data: z.union([z.string(), z.record(z.string(), z.string()), z.null()]).optional() });

export class ScraplingMcpClient implements Scraper {
  constructor(private readonly caller: McpCaller) {}

  static async connect(url: string, authToken: string): Promise<ScraplingMcpClient> {
    const client = new Client({ name: "planner", version: "0.1.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(url), {
        requestInit: { headers: { authorization: `Bearer ${authToken}` } },
      }),
    );
    return new ScraplingMcpClient(client);
  }

  async httpGet(url: string, headers?: Readonly<Record<string, string>>): Promise<HttpResult> {
    const response = await this.call(
      "make_request",
      {
        url,
        extraction_type: "text",
        main_content_only: false,
        ...(headers ? { headers } : {}),
      },
      ResponseSchema,
    );
    return { status: response.status, body: response.content.join("\n") };
  }

  async withBrowser<T>(run: (session: BrowserSession) => Promise<T>, options: BrowserOptions = {}): Promise<T> {
    const { session_id: id } = await this.call(
      "browser_open",
      { headless: options.headless ?? true },
      SessionSchema,
    );
    try {
      if (options.stateFile) {
        await this.callRaw("browser_load_state", { session_id: id, path: options.stateFile });
      }
      return await run(new McpBrowserSession(this, id));
    } finally {
      await this.callRaw("close_session", { session_id: id }).catch(() => undefined);
    }
  }

  async call<T>(name: string, args: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> {
    const result = await this.callRaw(name, args);
    const payload = result.structuredContent ?? this.parseText(name, result);
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      throw new ScraplingError(`Unexpected response from ${name}: ${parsed.error.message}`, { cause: parsed.error });
    }
    return parsed.data;
  }

  async callRaw(name: string, args: Record<string, unknown>): Promise<z.infer<typeof ToolResultSchema>> {
    let raw: unknown;
    try {
      raw = await this.caller.callTool({ name, arguments: args });
    } catch (error) {
      throw new ScraplingError(`${name} failed: ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      });
    }
    const result = ToolResultSchema.parse(raw);
    if (result.isError) {
      const message = result.content.map((c) => c.text ?? "").join(" ").trim();
      throw new ScraplingError(`${name} returned an error: ${message || "unknown"}`);
    }
    return result;
  }

  private parseText(name: string, result: z.infer<typeof ToolResultSchema>): unknown {
    const text = result.content.find((c) => c.type === "text")?.text;
    if (text === undefined) throw new ScraplingError(`${name} returned no content`);
    try {
      return JSON.parse(text);
    } catch (error) {
      throw new ScraplingError(`${name} returned non-JSON output`, { cause: error });
    }
  }
}

class McpBrowserSession implements BrowserSession {
  constructor(
    private readonly client: ScraplingMcpClient,
    private readonly sessionId: string,
  ) {}

  async visit(url: string, options: VisitOptions = {}): Promise<PageResult> {
    const response = await this.client.call(
      "browser_fetch",
      {
        url,
        session_id: this.sessionId,
        extraction_type: "html",
        main_content_only: false,
        network_idle: options.networkIdle ?? true,
        ...(options.waitSelector ? { wait_selector: options.waitSelector } : {}),
        ...(options.waitMs ? { wait: options.waitMs } : {}),
      },
      ResponseSchema,
    );
    return { status: response.status, content: response.content.join("\n") };
  }

  async capturedJson(urlPattern: string): Promise<CapturedJson[]> {
    const list = await this.client.call(
      "browser_network_requests",
      { session_id: this.sessionId, url_pattern: urlPattern, include_static: true, limit: 100 },
      NetworkListSchema,
    );
    const captured: CapturedJson[] = [];
    for (const request of list.requests) {
      const detail = await this.client.call(
        "browser_network_request",
        { session_id: this.sessionId, request_id: request.id, part: "response_body" },
        NetworkRequestSchema,
      );
      if (typeof detail.data !== "string") continue;
      try {
        captured.push({ url: request.url, status: request.status, json: JSON.parse(detail.data) });
      } catch {
        continue;
      }
    }
    return captured;
  }
}
