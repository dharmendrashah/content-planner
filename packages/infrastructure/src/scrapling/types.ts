export interface HttpResult {
  readonly status: number;
  readonly body: string;
}

export interface VisitOptions {
  readonly waitSelector?: string;
  readonly waitMs?: number;
  readonly networkIdle?: boolean;
}

export interface PageResult {
  readonly status: number;
  readonly content: string;
}

export interface CapturedJson {
  readonly url: string;
  readonly status: number;
  readonly json: unknown;
}

export interface BrowserSession {
  visit(url: string, options?: VisitOptions): Promise<PageResult>;
  capturedJson(urlPattern: string): Promise<CapturedJson[]>;
}

export interface BrowserOptions {
  readonly stateFile?: string;
  readonly headless?: boolean;
}

export interface HttpGetter {
  httpGet(url: string, headers?: Readonly<Record<string, string>>): Promise<HttpResult>;
}

export interface Scraper extends HttpGetter {
  withBrowser<T>(run: (session: BrowserSession) => Promise<T>, options?: BrowserOptions): Promise<T>;
}

export class ScraplingError extends Error {
  constructor(message: string, options?: { cause: unknown }) {
    super(message, options);
    this.name = "ScraplingError";
  }
}
