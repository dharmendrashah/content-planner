import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { Identity } from "@planner/application";

export interface OidcConfig {
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri: string;
}

export interface OidcEndpoints {
  readonly authorization: string;
  readonly token: string;
  readonly jwks: string;
  readonly endSession: string | null;
}

type Fetcher = (url: string | URL | Request, init?: RequestInit) => Promise<Response>;

const toBase64Url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

export const randomToken = (): string => toBase64Url(crypto.getRandomValues(new Uint8Array(32)));

export const pkceChallenge = async (verifier: string): Promise<string> =>
  toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));

export const buildAuthorizeUrl = (endpoints: OidcEndpoints, config: OidcConfig, flow: { state: string; nonce: string; challenge: string }): string => {
  const url = new URL(endpoints.authorization);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    scope: "openid email profile",
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: flow.challenge,
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
};

/** Swaps the one-time code for an ID token. The client secret travels only from our server to Authentik. */
export const exchangeCode = async (
  endpoints: OidcEndpoints,
  config: OidcConfig,
  grant: { code: string; verifier: string },
  fetcher: Fetcher = fetch,
): Promise<string> => {
  const response = await fetcher(endpoints.token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: grant.code,
      redirect_uri: config.redirectUri,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code_verifier: grant.verifier,
    }),
  });
  if (!response.ok) throw new Error(`Authentik refused the sign-in code (HTTP ${response.status}).`);
  const body = (await response.json()) as { id_token?: unknown };
  if (typeof body.id_token !== "string") throw new Error("Authentik sent no ID token.");
  return body.id_token;
};

export const verifyIdToken = async (
  idToken: string,
  expected: { issuer: string; clientId: string; nonce: string },
  keys: JWTVerifyGetKey,
): Promise<Identity> => {
  const { payload } = await jwtVerify(idToken, keys, { issuer: expected.issuer, audience: expected.clientId, algorithms: ["RS256"] });
  if (payload["nonce"] !== expected.nonce) throw new Error("The sign-in response did not match the request.");
  const email = payload["email"];
  if (typeof payload.sub !== "string" || typeof email !== "string" || email === "") throw new Error("Your Authentik account has no email address. Add one and sign in again.");
  const name = payload["name"];
  const groups = payload["groups"];
  return {
    sub: payload.sub,
    email,
    name: typeof name === "string" && name !== "" ? name : null,
    groups: Array.isArray(groups) ? groups.filter((g): g is string => typeof g === "string") : [],
  };
};

let cached: { issuer: string; endpoints: OidcEndpoints; keys: JWTVerifyGetKey } | null = null;

/** Reads Authentik's endpoints once from its discovery document, and keeps them. */
export const discover = async (issuer: string, fetcher: Fetcher = fetch): Promise<{ endpoints: OidcEndpoints; keys: JWTVerifyGetKey }> => {
  if (cached?.issuer === issuer) return cached;
  const response = await fetcher(new URL(".well-known/openid-configuration", issuer));
  if (!response.ok) throw new Error(`Could not read Authentik's configuration (HTTP ${response.status}).`);
  const doc = (await response.json()) as Record<string, unknown>;
  const need = (key: string): string => {
    const value = doc[key];
    if (typeof value !== "string") throw new Error(`Authentik's configuration has no ${key}.`);
    return value;
  };
  const endpoints: OidcEndpoints = {
    authorization: need("authorization_endpoint"),
    token: need("token_endpoint"),
    jwks: need("jwks_uri"),
    endSession: typeof doc["end_session_endpoint"] === "string" ? doc["end_session_endpoint"] : null,
  };
  cached = { issuer, endpoints, keys: createRemoteJWKSet(new URL(endpoints.jwks)) };
  return cached;
};
