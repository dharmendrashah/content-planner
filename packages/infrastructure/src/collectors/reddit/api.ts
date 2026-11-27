import { z } from "zod";
import type { HttpGetter, HttpResult } from "../../scrapling/types";

const TokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number() });

export interface RedditApiOptions {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly userAgent?: string;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
}

const WWW = "https://www.reddit.com";
const API = "https://oauth.reddit.com";
const REFRESH_MARGIN_MS = 60_000;

export class RedditApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RedditApiError";
  }
}

/** Serves www.reddit.com URLs through Reddit's official OAuth API (app-only token). */
export class RedditApiClient implements HttpGetter {
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly userAgent: string;
  private token: { value: string; expiresAt: number } | null = null;

  constructor(private readonly options: RedditApiOptions) {
    this.fetchImpl = options.fetch ?? fetch;
    this.now = options.now ?? Date.now;
    this.userAgent = options.userAgent ?? "planner/0.1 (personal research tool)";
  }

  async httpGet(url: string): Promise<HttpResult> {
    const target = this.toApiUrl(url);
    let response = await this.request(target, await this.accessToken());
    if (response.status === 401) {
      this.token = null;
      response = await this.request(target, await this.accessToken());
    }
    return { status: response.status, body: await response.text() };
  }

  private toApiUrl(url: string): string {
    const parsed = new URL(url);
    if (parsed.origin !== WWW) throw new RedditApiError(`Not a reddit.com URL: ${url}`);
    const path = parsed.pathname.replace(/\.json$/, "");
    const query = new URLSearchParams(parsed.search);
    query.set("raw_json", "1");
    return `${API}${path}?${query.toString()}`;
  }

  private request(url: string, token: string): Promise<Response> {
    return this.fetchImpl(url, { headers: { authorization: `Bearer ${token}`, "user-agent": this.userAgent } });
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt - REFRESH_MARGIN_MS > this.now()) return this.token.value;
    const basic = Buffer.from(`${this.options.clientId}:${this.options.clientSecret}`).toString("base64");
    const response = await this.fetchImpl(`${WWW}/api/v1/access_token`, {
      method: "POST",
      headers: { authorization: `Basic ${basic}`, "content-type": "application/x-www-form-urlencoded", "user-agent": this.userAgent },
      body: "grant_type=client_credentials",
    });
    if (!response.ok) throw new RedditApiError(`Reddit refused the API credentials (status ${response.status}). Check REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET.`);
    const parsed = TokenSchema.safeParse(await response.json());
    if (!parsed.success) throw new RedditApiError("Reddit returned an unexpected token response.");
    this.token = { value: parsed.data.access_token, expiresAt: this.now() + parsed.data.expires_in * 1000 };
    return this.token.value;
  }
}
