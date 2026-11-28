import { describe, expect, it } from "vitest";
import { createSessionToken, openSignInFlow, readSessionToken, sealSignInFlow } from "./auth";

const secret = "a-long-secret-for-tests-0123456789";
const now = Date.UTC(2026, 10, 27);
const user = "0b9e3c1a-1111-4222-8333-444455556666";

describe("session tokens", () => {
  it("returns the user a fresh token was made for", async () => {
    expect(await readSessionToken(await createSessionToken(secret, user, now), secret, now + 1000)).toBe(user);
  });
  it("rejects an expired token", async () => {
    const token = await createSessionToken(secret, user, now);
    expect(await readSessionToken(token, secret, now + 8 * 24 * 3_600_000)).toBeNull();
  });
  it("rejects a token signed with another secret", async () => {
    const token = await createSessionToken("another-secret-another-secret-123", user, now);
    expect(await readSessionToken(token, secret, now)).toBeNull();
  });
  it("rejects a token whose user was swapped for someone else's", async () => {
    const [, expires, signature] = (await createSessionToken(secret, user, now)).split(".");
    expect(await readSessionToken(`someone-else.${expires ?? ""}.${signature ?? ""}`, secret, now)).toBeNull();
  });
  it("rejects a tampered expiry", async () => {
    const [id, , signature] = (await createSessionToken(secret, user, now)).split(".");
    expect(await readSessionToken(`${id ?? ""}.${now + 999_999_999_999}.${signature ?? ""}`, secret, now)).toBeNull();
  });
  it("rejects missing and malformed tokens", async () => {
    expect(await readSessionToken(undefined, secret, now)).toBeNull();
    expect(await readSessionToken("garbage", secret, now)).toBeNull();
    expect(await readSessionToken("1.2.3.4", secret, now)).toBeNull();
  });
});

describe("sign-in flow cookie", () => {
  const flow = { state: "s", nonce: "n", verifier: "v-with-_-and--chars" };

  it("gives back what was sealed", async () => {
    expect(await openSignInFlow(await sealSignInFlow(secret, flow, now), secret, now + 1000)).toEqual(flow);
  });
  it("expires after ten minutes", async () => {
    expect(await openSignInFlow(await sealSignInFlow(secret, flow, now), secret, now + 11 * 60_000)).toBeNull();
  });
  it("rejects another secret, a changed body and rubbish", async () => {
    const sealed = await sealSignInFlow(secret, flow, now);
    expect(await openSignInFlow(sealed, "another-secret-another-secret-123", now)).toBeNull();
    const [, signature] = sealed.split(".");
    const forged = btoa(JSON.stringify({ ...flow, state: "other", exp: now + 1e9 }));
    expect(await openSignInFlow(`${forged}.${signature ?? ""}`, secret, now)).toBeNull();
    expect(await openSignInFlow("garbage", secret, now)).toBeNull();
    expect(await openSignInFlow(undefined, secret, now)).toBeNull();
  });
});
