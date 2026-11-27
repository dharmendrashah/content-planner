import type { BrowserSession, CapturedJson, HttpResult, PageResult, Scraper } from "./types";

export interface FakeScraperScript {
  readonly http?: HttpResult | Error;
  readonly page?: PageResult | Error;
  readonly captured?: readonly CapturedJson[];
}

export class FakeScraper implements Scraper {
  readonly visited: string[] = [];
  readonly httpCalls: string[] = [];
  readonly browserOptions: unknown[] = [];

  constructor(private readonly script: FakeScraperScript) {}

  httpGet(url: string): Promise<HttpResult> {
    this.httpCalls.push(url);
    const result = this.script.http ?? { status: 200, body: "" };
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  }

  withBrowser<T>(run: (session: BrowserSession) => Promise<T>, options?: unknown): Promise<T> {
    this.browserOptions.push(options);
    const script = this.script;
    const visited = this.visited;
    const session: BrowserSession = {
      visit(url) {
        visited.push(url);
        const page = script.page ?? { status: 200, content: "<html></html>" };
        return page instanceof Error ? Promise.reject(page) : Promise.resolve(page);
      },
      capturedJson() {
        return Promise.resolve([...(script.captured ?? [])]);
      },
    };
    return run(session);
  }
}
