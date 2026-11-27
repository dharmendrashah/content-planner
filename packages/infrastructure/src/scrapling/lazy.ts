import { ScraplingMcpClient } from "./client";
import type { BrowserOptions, BrowserSession, HttpResult, Scraper } from "./types";

export class LazyScraper implements Scraper {
  private client: Promise<ScraplingMcpClient> | null = null;

  constructor(
    private readonly url: string,
    private readonly token: string,
  ) {}

  private connection(): Promise<ScraplingMcpClient> {
    this.client ??= ScraplingMcpClient.connect(this.url, this.token).catch((error: unknown) => {
      this.client = null;
      throw error;
    });
    return this.client;
  }

  async httpGet(url: string, headers?: Readonly<Record<string, string>>): Promise<HttpResult> {
    return (await this.connection()).httpGet(url, headers);
  }

  async withBrowser<T>(run: (session: BrowserSession) => Promise<T>, options?: BrowserOptions): Promise<T> {
    return (await this.connection()).withBrowser(run, options);
  }
}
