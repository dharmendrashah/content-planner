import { describe, expect, it } from "vitest";
import { slopFindings } from "./index";

const rules = (text: string): string[] => slopFindings(text).map((f) => f.rule);

describe("slopFindings", () => {
  it("accepts plain, specific writing", () => {
    expect(slopFindings("We booked 14 calls from 600 emails. Two sequences did the work.")).toEqual([]);
  });
  it("flags em dashes", () => {
    expect(rules("Cold email works \u2014 when you write it well.")).toContain("em dash");
  });
  it("flags throat-clearing openers", () => {
    expect(rules("Here's the thing: nobody reads your pitch.")).toContain("throat-clearing opener");
    expect(rules("The truth is, you need more reps.")).toContain("throat-clearing opener");
  });
  it("flags binary contrasts", () => {
    expect(rules("It's not a volume problem, it's a targeting problem.")).toContain("binary contrast");
  });
  it("flags corporate filler", () => {
    expect(rules("Leverage AI to supercharge your pipeline.")).toEqual(expect.arrayContaining(["corporate filler"]));
  });
  it("flags announced frameworks", () => {
    expect(rules("Here is a three-step framework for outbound infrastructure:")).toContain("announced framework");
    expect(rules("Here's the checklist I use.")).toContain("announced framework");
    expect(rules("The framework has three steps.")).toEqual([]);
  });
  it("flags engagement bait", () => {
    expect(rules("Comment 'SEND' below and I'll DM you the template.")).toContain("engagement bait");
  });
  it("flags comment-gated and DM-gated offers in either wording", () => {
    expect(rules("Comment SEND and I will DM you the template.")).toContain("engagement bait");
    expect(rules("Comment 'GUIDE' to get the full playbook.")).toContain("engagement bait");
    expect(rules("DM me and I'll share the sequence.")).toContain("engagement bait");
    expect(rules("Tell me in the comments which step you would change.")).toEqual([]);
  });
  it("returns each occurrence", () => {
    expect(slopFindings("a \u2014 b \u2014 c")).toHaveLength(2);
  });
});
