import { describe, expect, it } from "vitest";
import { unsupportedClaims } from "./index";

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
