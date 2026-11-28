import { describe, expect, it } from "vitest";
import { renderGuide } from "./guide";
import { TOOLS } from "./tools";

describe("renderGuide", () => {
  const text = renderGuide("https://daybook.example.com/api/mcp");

  it("explains how to connect, with the address filled in and no real token", () => {
    expect(text).toContain("https://daybook.example.com/api/mcp");
    expect(text).toContain("claude mcp add");
    expect(text).toContain("Authorization: Bearer YOUR_TOKEN");
    expect(text).not.toMatch(/dbk_[A-Za-z0-9_-]{43}/);
  });

  it("describes every tool: what it does, what it takes, and whether it changes anything", () => {
    for (const tool of TOOLS) {
      expect(text).toContain(tool.name);
      expect(text).toContain(tool.description);
    }
    expect(text).toMatch(/taskId \(text, required\)/);
    expect(text).toMatch(/platform \(one of [a-z, ]+, required\)/);
    expect(text).toContain("CHANGES DATA");
  });

  it("has no em dashes, which this project's writing avoids", () => {
    expect(text).not.toContain("\u2014");
  });
});
