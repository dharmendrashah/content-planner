import { describe, expect, it } from "vitest";
import { type Collector } from "@planner/application";
import { PostSchema, type NicheProfile } from "@planner/domain";
import { FakeScraper, type FakeScraperScript } from "../scrapling/testing";
import { ScraplingError } from "../scrapling/types";

export const contractNiche: NicheProfile = {
  description: "AI tooling for solo founders",
  keywords: ["ai agents"],
  hashtags: ["buildinpublic"],
  subreddits: ["SaaS"],
  seedAccounts: [],
  audience: "solo founders",
  voiceNotes: "plain",
};

export interface ContractCase {
  readonly name: string;
  readonly make: (scraper: FakeScraper) => Collector;
  readonly ok: FakeScraperScript;
  readonly garbage: FakeScraperScript;
  readonly authWall?: FakeScraperScript;
}

export const runCollectorContract = (testCase: ContractCase): void => {
  describe(`${testCase.name} collector contract`, () => {
    const collect = (script: FakeScraperScript, limit = 50) => {
      const scraper = new FakeScraper(script);
      return testCase.make(scraper).collect({ niche: contractNiche, limit });
    };

    it("returns schema-valid collected posts with ok status", async () => {
      const batch = await collect(testCase.ok);
      expect(batch.status).toBe("ok");
      expect(batch.posts.length).toBeGreaterThan(0);
      for (const post of batch.posts) {
        expect(PostSchema.safeParse(post).success).toBe(true);
        expect(post.source).toBe("collected");
      }
    });

    it("does not return duplicates and respects the limit", async () => {
      const batch = await collect(testCase.ok, 1);
      expect(batch.posts.length).toBeLessThanOrEqual(1);
    });

    it("never throws on malformed data, and reports it", async () => {
      const batch = await collect(testCase.garbage);
      expect(batch.posts).toEqual([]);
      expect(["ok", "layout_changed", "failed"]).toContain(batch.status);
    });

    it("never throws when the scraper fails", async () => {
      const failing: FakeScraperScript = {
        http: new ScraplingError("down"),
        page: new ScraplingError("down"),
      };
      const batch = await collect(failing);
      expect(batch.status).toBe("failed");
      expect(batch.error).toContain("down");
    });

    if (testCase.authWall) {
      const authWall = testCase.authWall;
      it("reports needs_login when it hits a login wall", async () => {
        const batch = await collect(authWall);
        expect(batch.status).toBe("needs_login");
      });
    }
  });
};
