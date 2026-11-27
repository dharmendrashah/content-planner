import { describe, expect, it } from "vitest";
import type { StoredPost } from "@planner/application";
import { FakeScraper } from "../scrapling/testing";
import { DisallowedUrlError, ScraplingEnricher, assertAllowedUrl } from "./enricher";

const post = (overrides: Partial<StoredPost> = {}): StoredPost => ({
  id: "1",
  platform: "reddit",
  source: "collected",
  externalId: "abc",
  url: "https://www.reddit.com/r/SaaS/comments/abc/title/",
  authorHandle: "a",
  text: "post text",
  mediaType: "text",
  postedAt: new Date(),
  metrics: {},
  embedding: null,
  embeddingModel: null,
  ...overrides,
});

const thread = JSON.stringify([
  { data: { children: [] } },
  { data: { children: [{ data: { body: "great point" } }, { data: { body: "disagree" } }, { data: {} }] } },
]);

describe("assertAllowedUrl", () => {
  it("accepts the platform's own hosts and rejects others", () => {
    expect(() => {
      assertAllowedUrl("reddit", "https://www.reddit.com/r/x");
    }).not.toThrow();
    expect(() => {
      assertAllowedUrl("reddit", "https://evil.example.com/r/x");
    }).toThrow(DisallowedUrlError);
    expect(() => {
      assertAllowedUrl("x", "https://reddit.com/x");
    }).toThrow(DisallowedUrlError);
    expect(() => {
      assertAllowedUrl("x", "not a url");
    }).toThrow(DisallowedUrlError);
  });
});

describe("ScraplingEnricher", () => {
  it("adds top comments for reddit posts", async () => {
    const scraper = new FakeScraper({ http: { status: 200, body: thread } });
    const result = await new ScraplingEnricher(scraper).enrich(post());
    expect(result.topComments).toEqual(["great point", "disagree"]);
    expect(result.fullText).toBe("post text");
    expect(scraper.httpCalls[0]).toBe("https://www.reddit.com/r/SaaS/comments/abc/title.json?limit=15&sort=top");
  });

  it("returns the original text when the thread cannot be read", async () => {
    const scraper = new FakeScraper({ http: { status: 200, body: "<html>blocked</html>" } });
    const result = await new ScraplingEnricher(scraper).enrich(post());
    expect(result).toEqual({ fullText: "post text", topComments: [], transcript: null });
  });

  it("refuses a post whose URL points to a foreign host", async () => {
    const scraper = new FakeScraper({});
    await expect(new ScraplingEnricher(scraper).enrich(post({ url: "https://evil.example.com/x" }))).rejects.toBeInstanceOf(
      DisallowedUrlError,
    );
    expect(scraper.httpCalls).toHaveLength(0);
  });

  it("passes other platforms through without fetching", async () => {
    const scraper = new FakeScraper({});
    const result = await new ScraplingEnricher(scraper).enrich(post({ platform: "x", url: "https://x.com/a/status/1" }));
    expect(result.topComments).toEqual([]);
    expect(scraper.httpCalls).toHaveLength(0);
  });
});
