import { describe, expect, it } from "vitest";
import { renderReport } from "./report";

describe("renderReport", () => {
  it("shows the picks first, then each step with pass counts and findings", () => {
    const md = renderReport({
      business: "Coldbirds",
      startedAt: "2026-11-27T12:00:00Z",
      spentUsd: 1.234,
      picks: [{ label: "Post", platform: "linkedin", url: "https://example.com/p", evidence: "@a, 5.4K likes", why: "Strong hook", body: "Draft text" }],
      steps: [
        {
          title: "Collection",
          notes: ["7 platforms"],
          reports: [
            { step: "collection", subject: "x", kind: "rules", pass: true, score: 10, strengths: ["recent: 90%"], problems: [], fixes: [], fabricatedClaims: false },
            { step: "collection", subject: "reddit", kind: "llm", pass: false, score: 4.5, strengths: [], problems: ["mostly job ads"], fixes: ["drop r/jobs"], fabricatedClaims: false },
          ],
        },
      ],
    });
    expect(md.indexOf("What to publish today")).toBeLessThan(md.indexOf("How each step was judged"));
    expect(md).toContain("$1.234");
    expect(md).toContain("1 of 2 checks passed.");
    expect(md).toContain("**FAIL** judge · reddit · 4.5/10");
    expect(md).toContain("- - mostly job ads");
    expect(md).toContain("fix: drop r/jobs");
    expect(md).toContain("Draft text");
    expect(md).toContain("Evidence: @a, 5.4K likes");
  });
});
