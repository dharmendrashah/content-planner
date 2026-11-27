import { describe, expect, it } from "vitest";
import { FakeScraper } from "../scrapling/testing";
import { PlatformPostReader } from "./reader";
import listing from "./reddit/fixtures/listing.json";
import xFixture from "./x/fixtures/search_timeline.json";

const clock = { now: () => new Date("2026-11-27T12:00:00Z") };
const reader = (script: ConstructorParameters<typeof FakeScraper>[0]) =>
  new PlatformPostReader(new FakeScraper(script), clock, (p) => `state/${p}.json`);

describe("PlatformPostReader", () => {
  it("reads a reddit post and its metrics from the thread JSON", async () => {
    const thread = JSON.stringify([listing, { data: { children: [] } }]);
    const post = await reader({ http: { status: 200, body: thread } }).read("reddit", "https://www.reddit.com/r/SaaS/comments/1abc23/x/");
    expect(post).toMatchObject({ externalId: "1abc23", metrics: { likes: 1840, comments: 212 } });
  });

  it("returns null when reddit does not respond usefully", async () => {
    expect(await reader({ http: { status: 403, body: "" } }).read("reddit", "https://www.reddit.com/r/a/comments/1/x/")).toBeNull();
    expect(await reader({ http: { status: 200, body: "<html>" } }).read("reddit", "https://www.reddit.com/r/a/comments/1/x/")).toBeNull();
  });

  it("finds the matching post in captured browser JSON by its id in the URL", async () => {
    const r = reader({ captured: [{ url: "https://x.com/i/api/graphql/abc/TweetDetail", status: 200, json: xFixture }] });
    const post = await r.read("x", "https://x.com/levelsio/status/1850000000000000001");
    expect(post).toMatchObject({ externalId: "1850000000000000001", metrics: { likes: 5400 } });
  });

  it("returns null when no captured post matches the URL", async () => {
    const r = reader({ captured: [{ url: "https://x.com/i/api/graphql/abc/TweetDetail", status: 200, json: xFixture }] });
    expect(await r.read("x", "https://x.com/someone/status/999")).toBeNull();
  });
});
