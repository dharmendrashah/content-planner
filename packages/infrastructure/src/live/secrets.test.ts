import { describe, expect, it } from "vitest";
import { parseEnvFile } from "./secrets";

describe("parseEnvFile", () => {
  it("returns only the wanted keys and ignores everything else", () => {
    const text = ["# comment", "DB_PASSWORD=hunter2", "MINDCASE_API_KEY=mk_abc", "export AI_API_KEY='g-123'", "OTHER=\"x\""].join("\n");
    expect(parseEnvFile(text, ["MINDCASE_API_KEY", "AI_API_KEY"])).toEqual({ MINDCASE_API_KEY: "mk_abc", AI_API_KEY: "g-123" });
  });
  it("keeps equals signs inside values and skips empty ones", () => {
    expect(parseEnvFile("A=x=y==\nB=\nC=  spaced  ", ["A", "B", "C"])).toEqual({ A: "x=y==", C: "spaced" });
  });
  it("handles CRLF line endings", () => {
    expect(parseEnvFile("A=1\r\nB=2\r\n", ["A", "B"])).toEqual({ A: "1", B: "2" });
  });
});
