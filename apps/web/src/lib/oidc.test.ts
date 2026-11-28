import { SignJWT, exportJWK, generateKeyPair, createLocalJWKSet, type JWTPayload } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { buildAuthorizeUrl, exchangeCode, pkceChallenge, randomToken, verifyIdToken, type OidcEndpoints } from "./oidc";

const ISSUER = "https://auth.example.com/application/o/daybook/";
const config = { issuer: ISSUER, clientId: "daybook", clientSecret: "shh", redirectUri: "https://daybook.example.com/auth/callback" };
const endpoints: OidcEndpoints = { authorization: "https://auth.example.com/application/o/authorize/", token: "https://auth.example.com/application/o/token/", jwks: "https://auth.example.com/jwks/", endSession: "https://auth.example.com/end/" };

let signWith: (claims: JWTPayload, over?: { issuer?: string; audience?: string; expiresIn?: string }) => Promise<string>;
let keys: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), alg: "RS256", kid: "k1" }] });
  signWith = (claims, over = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(over.issuer ?? ISSUER)
      .setAudience(over.audience ?? "daybook")
      .setIssuedAt()
      .setExpirationTime(over.expiresIn ?? "5m")
      .sign(privateKey);
});

const claims = { sub: "abc123", email: "Alice@Example.com", name: "Alice", groups: ["daybook-admins"], nonce: "n1" };

describe("verifyIdToken", () => {
  it("reads the identity out of a valid token", async () => {
    expect(await verifyIdToken(await signWith(claims), { issuer: ISSUER, clientId: "daybook", nonce: "n1" }, keys)).toEqual({
      sub: "abc123",
      email: "Alice@Example.com",
      name: "Alice",
      groups: ["daybook-admins"],
    });
  });
  it("defaults to no groups and no name", async () => {
    const identity = await verifyIdToken(await signWith({ sub: "s", email: "a@b.c", nonce: "n1" }), { issuer: ISSUER, clientId: "daybook", nonce: "n1" }, keys);
    expect(identity).toMatchObject({ name: null, groups: [] });
  });
  it("rejects the wrong nonce, issuer, audience, an expired token and a token without an email", async () => {
    const expected = { issuer: ISSUER, clientId: "daybook", nonce: "n1" };
    await expect(verifyIdToken(await signWith({ ...claims, nonce: "other" }), expected, keys)).rejects.toThrow();
    await expect(verifyIdToken(await signWith(claims, { issuer: "https://evil.example/" }), expected, keys)).rejects.toThrow();
    await expect(verifyIdToken(await signWith(claims, { audience: "someone-else" }), expected, keys)).rejects.toThrow();
    await expect(verifyIdToken(await signWith(claims, { expiresIn: "-1m" }), expected, keys)).rejects.toThrow();
    await expect(verifyIdToken(await signWith({ sub: "s", nonce: "n1" }), expected, keys)).rejects.toThrow(/email/i);
  });
  it("rejects a token signed by a key we do not trust", async () => {
    const other = await generateKeyPair("RS256");
    const forged = await new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer(ISSUER).setAudience("daybook").setExpirationTime("5m").sign(other.privateKey);
    await expect(verifyIdToken(forged, { issuer: ISSUER, clientId: "daybook", nonce: "n1" }, keys)).rejects.toThrow();
  });
});

describe("pkce and the authorize link", () => {
  it("matches the RFC 7636 example", async () => {
    expect(await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
  it("makes unguessable, url-safe random values", () => {
    const a = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(a);
  });
  it("builds a code-flow link with state, nonce and an S256 challenge", () => {
    const url = new URL(buildAuthorizeUrl(endpoints, config, { state: "st", nonce: "no", challenge: "ch" }));
    expect(url.origin + url.pathname).toBe(endpoints.authorization);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: "code",
      client_id: "daybook",
      redirect_uri: config.redirectUri,
      scope: "openid email profile",
      state: "st",
      nonce: "no",
      code_challenge: "ch",
      code_challenge_method: "S256",
    });
  });
});

describe("exchangeCode", () => {
  it("posts the code with the verifier and the client secret, and returns the id token", async () => {
    let sent: { url: string; body: URLSearchParams } | null = null;
    const fetcher = (url: string | URL | Request, init?: RequestInit) => {
      sent = { url: typeof url === "string" ? url : "", body: new URLSearchParams(init?.body as URLSearchParams) };
      return Promise.resolve(Response.json({ id_token: "the.id.token", access_token: "x" }));
    };
    expect(await exchangeCode(endpoints, config, { code: "c", verifier: "v" }, fetcher)).toBe("the.id.token");
    expect(sent).not.toBeNull();
    expect(Object.fromEntries((sent as unknown as { body: URLSearchParams }).body)).toEqual({
      grant_type: "authorization_code",
      code: "c",
      redirect_uri: config.redirectUri,
      client_id: "daybook",
      client_secret: "shh",
      code_verifier: "v",
    });
  });
  it("fails clearly when Authentik refuses or sends no id token", async () => {
    await expect(exchangeCode(endpoints, config, { code: "c", verifier: "v" }, () => Promise.resolve(new Response("nope", { status: 400 })))).rejects.toThrow(/400/);
    await expect(exchangeCode(endpoints, config, { code: "c", verifier: "v" }, () => Promise.resolve(Response.json({})))).rejects.toThrow(/id token/i);
  });
});
