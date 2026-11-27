import { describe, expect, it } from "vitest";
import type { NicheProfile } from "@planner/domain";
import { toDraft, toList } from "./niche-draft";

const profile: NicheProfile = {
  description: "Coldbirds",
  keywords: ["cold email outreach", "linkedin outreach"],
  hashtags: ["coldemail"],
  subreddits: ["sales", "coldemail"],
  seedAccounts: [{ platform: "x", handle: "coldemailchris" }],
  audience: "GTM experts",
  voiceNotes: "plain",
};

describe("toDraft", () => {
  it("turns a profile into one-item-per-line fields", () => {
    expect(toDraft(profile)).toEqual({
      description: "Coldbirds",
      keywords: "cold email outreach\nlinkedin outreach",
      hashtags: "coldemail",
      subreddits: "sales\ncoldemail",
      audience: "GTM experts",
      voiceNotes: "plain",
      seedAccounts: "x:coldemailchris",
    });
  });
});

describe("toList", () => {
  it("reads lines or commas, trims, and strips #, @ and r/", () => {
    expect(toList("r/sales\n#coldemail, @someone\n\n  b2b_sales  ")).toEqual(["sales", "coldemail", "someone", "b2b_sales"]);
  });
  it("round-trips with toDraft", () => {
    expect(toList(toDraft(profile).subreddits)).toEqual(profile.subreddits);
  });
});
