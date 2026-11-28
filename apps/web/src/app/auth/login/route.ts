import { NextResponse } from "next/server";
import { FLOW_COOKIE, FLOW_TTL_SECONDS, sealSignInFlow } from "@/lib/auth";
import { getWebEnv, oidcConfig, secureCookies } from "@/lib/env";
import { buildAuthorizeUrl, discover, pkceChallenge, randomToken } from "@/lib/oidc";

export const dynamic = "force-dynamic";

/** Sends the person to Authentik, remembering what is needed to check their return. */
export async function GET(): Promise<NextResponse> {
  const env = getWebEnv();
  const config = oidcConfig(env);
  const { endpoints } = await discover(config.issuer);
  const flow = { state: randomToken(), nonce: randomToken(), verifier: randomToken() };
  const response = NextResponse.redirect(buildAuthorizeUrl(endpoints, config, { state: flow.state, nonce: flow.nonce, challenge: await pkceChallenge(flow.verifier) }));
  response.cookies.set(FLOW_COOKIE, await sealSignInFlow(env.SESSION_SECRET, flow, Date.now()), {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(),
    path: "/auth",
    maxAge: FLOW_TTL_SECONDS,
  });
  return response;
}
