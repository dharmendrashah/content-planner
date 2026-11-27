import { describe, expect, it } from "vitest";
import { salesCtaCount, specificFigures, unsourcedStatistics, unsupportedClaims } from "./index";

describe("unsupportedClaims", () => {
  it.each([
    "We ran $40k/mo in pipeline with zero cold calls.",
    "We tracked 25 outbound infrastructure setups last month.",
    "I booked 14 calls from 600 emails.",
    "Our clients moved reply rates from 1.5% to 4.8%.",
    "Last quarter we migrated 12 domains and cut spam flags by 60%.",
  ])("flags a first-person result: %s", (text) => {
    expect(unsupportedClaims(text)).toHaveLength(1);
  });

  it.each([
    "Cap each inbox at 25 sends a day.",
    "Most campaigns fail because one person handles eight jobs.",
    "If you send 50 connection requests a day, LinkedIn flags the account.",
    "We believe the subject line matters more than the signature.",
    "Here is the checklist I use before a launch.",
    "Booked [your number] calls from [your number] emails.",
    "We ran [your result] last quarter.",
  ])("leaves advice, opinion and placeholders alone: %s", (text) => {
    expect(unsupportedClaims(text)).toEqual([]);
  });

  it("returns each offending sentence from a longer text", () => {
    const text = "Domain burn is common.\nWe rebuilt 8 domains in 3 weeks. Cap sends at 30 per inbox. I saw replies double.";
    expect(unsupportedClaims(text)).toEqual(["We rebuilt 8 domains in 3 weeks."]);
  });
});

describe("salesCtaCount", () => {
  it.each([
    ["The NEW Rules of Cold Email Book an Intro Call With Us", 1],
    ["Alex Hormozi's advice on cold outreach. Have us run this play. Apply to work with us.", 2],
    ["Free audit of your outbound. Done-for-you appointment setting.", 2],
  ])("counts calls to action in %s", (text, count) => {
    expect(salesCtaCount(text)).toBe(count);
  });
  it.each([
    "Cap each inbox at 30 emails a day and warm new domains for 14 days.",
    "I booked a call with a client and asked about their reply rate.",
    "Our agency template for subject lines under four words.",
  ])("leaves teaching content alone: %s", (text) => {
    expect(salesCtaCount(text)).toBe(0);
  });
});

describe("unsourcedStatistics", () => {
  it.each([
    "Specific context gets 40% higher reply rates.",
    "Studies show personalised openers win.",
    "Replies rose 3x, according to our tests.",
    "Up to 10% of B2B emails become invalid within six months.",
    "About 30% of lists are stale on day one.",
  ])("flags %s", (text) => {
    expect(unsourcedStatistics(text).length).toBeGreaterThan(0);
  });
  it.each([
    "Keep bounce rate under 2% before you scale a domain.",
    "Cap each inbox at 30 emails a day.",
    "Warm new domains for 14 days.",
  ])("allows thresholds and limits: %s", (text) => {
    expect(unsourcedStatistics(text)).toEqual([]);
  });
});

describe("specificFigures", () => {
  it("finds money and large numbers but not small limits", () => {
    expect(specificFigures("Booking 10 calls takes over 3,400 touches and a $7,500 pass. Cap at 30 per inbox.").sort()).toEqual(["$7500", "3400"]);
    expect(specificFigures("Cap at 30 per inbox for 14 days.")).toEqual([]);
  });
});
