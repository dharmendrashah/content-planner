import { describe, expect, it } from "vitest";
import { compactNumber, describeLift, formatLabel, longDate, timeAgo, withArticle } from "./format";

describe("describeLift", () => {
  it("states lift as a multiple of the creator's usual result", () => {
    expect(describeLift(Math.log(2.4))).toBe("2.4x your usual");
    expect(describeLift(Math.log(0.5))).toBe("2.0x below your usual");
    expect(describeLift(0.01)).toBe("about your usual");
  });
});

describe("labels", () => {
  it("maps known formats and humanises unknown ones", () => {
    expect(formatLabel("short_video")).toBe("Short video");
    expect(formatLabel("audio_note")).toBe("audio note");
  });
});

describe("formatting", () => {
  it("shortens big numbers", () => {
    expect(compactNumber(1_240_000)).toBe("1.2M");
    expect(compactNumber(900)).toBe("900");
  });
  it("renders a long UTC date", () => {
    expect(longDate("2026-11-27")).toBe("Friday 27 November");
  });
  it("describes elapsed time", () => {
    const now = new Date("2026-11-27T12:00:00Z");
    expect(timeAgo(new Date("2026-11-27T11:59:30Z"), now)).toBe("just now");
    expect(timeAgo(new Date("2026-11-27T11:15:00Z"), now)).toBe("45 min ago");
    expect(timeAgo(new Date("2026-11-27T06:00:00Z"), now)).toBe("6 h ago");
    expect(timeAgo(new Date("2026-11-20T12:00:00Z"), now)).toBe("7 days ago");
  });
});

describe("withArticle", () => {
  it("picks a or an", () => {
    expect(withArticle("image post")).toBe("an image post");
    expect(withArticle("short video")).toBe("a short video");
    expect(withArticle("thread")).toBe("a thread");
  });
});
