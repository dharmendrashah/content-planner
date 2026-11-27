import { describe, expect, it } from "vitest";
import { createSessionToken, passwordMatches, verifySessionToken } from "./auth";

const secret = "a-long-secret-for-tests-0123456789";
const now = Date.UTC(2026, 10, 27);

describe("session tokens", () => {
  it("accepts a fresh token", async () => {
    expect(await verifySessionToken(await createSessionToken(secret, now), secret, now + 1000)).toBe(true);
  });
  it("rejects an expired token", async () => {
    const token = await createSessionToken(secret, now);
    expect(await verifySessionToken(token, secret, now + 31 * 24 * 3_600_000)).toBe(false);
  });
  it("rejects a token signed with another secret", async () => {
    const token = await createSessionToken("another-secret-another-secret-123", now);
    expect(await verifySessionToken(token, secret, now)).toBe(false);
  });
  it("rejects a tampered expiry", async () => {
    const [, signature] = (await createSessionToken(secret, now)).split(".");
    expect(await verifySessionToken(`${now + 999_999_999_999}.${signature ?? ""}`, secret, now)).toBe(false);
  });
  it("rejects missing and malformed tokens", async () => {
    expect(await verifySessionToken(undefined, secret, now)).toBe(false);
    expect(await verifySessionToken("garbage", secret, now)).toBe(false);
    expect(await verifySessionToken("1.2.3", secret, now)).toBe(false);
  });
});

describe("passwordMatches", () => {
  it("matches only the exact password", async () => {
    expect(await passwordMatches("hunter2", "hunter2", secret)).toBe(true);
    expect(await passwordMatches("hunter3", "hunter2", secret)).toBe(false);
    expect(await passwordMatches("", "hunter2", secret)).toBe(false);
  });
});
