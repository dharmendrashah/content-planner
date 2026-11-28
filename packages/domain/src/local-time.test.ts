import { describe, expect, it } from "vitest";
import { localDate, localMinutes } from "./index";

describe("local time", () => {
  it("uses the calendar date in the given timezone, not UTC", () => {
    const earlyIst = new Date("2026-11-27T23:30:00Z");
    expect(localDate(earlyIst, "UTC")).toBe("2026-11-27");
    expect(localDate(earlyIst, "Asia/Kolkata")).toBe("2026-11-28");
  });
  it("gives minutes since local midnight", () => {
    expect(localMinutes(new Date("2026-11-28T00:30:00Z"), "Asia/Kolkata")).toBe(6 * 60);
    expect(localMinutes(new Date("2026-11-28T00:00:00Z"), "UTC")).toBe(0);
    expect(localMinutes(new Date("2026-11-28T18:30:00Z"), "Asia/Kolkata")).toBe(0);
  });
});
