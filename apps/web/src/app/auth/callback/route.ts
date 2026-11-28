import { NextResponse, type NextRequest } from "next/server";
import { AccountSuspendedError, EmailInUseError } from "@planner/application";
import { FLOW_COOKIE, ID_TOKEN_COOKIE, SESSION_COOKIE, SESSION_TTL_SECONDS, createSessionToken, openSignInFlow } from "@/lib/auth";
import { getWebEnv, oidcConfig, secureCookies } from "@/lib/env";
import { discover, exchangeCode, verifyIdToken } from "@/lib/oidc";
import { getServices } from "@/lib/services";

export const dynamic = "force-dynamic";

const back = (env: { PUBLIC_URL: string }, error?: string): NextResponse => {
  const response = NextResponse.redirect(new URL(error ? `/login?error=${error}` : "/", env.PUBLIC_URL));
  response.cookies.delete({ name: FLOW_COOKIE, path: "/auth" });
  return response;
};

/** Where Authentik sends the person back to. Checks the response, then signs them in. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const env = getWebEnv();
  const params = request.nextUrl.searchParams;
  if (params.get("error")) return back(env, "denied");

  const flow = await openSignInFlow(request.cookies.get(FLOW_COOKIE)?.value, env.SESSION_SECRET, Date.now());
  const code = params.get("code");
  if (!flow || !code || params.get("state") !== flow.state) return back(env, "expired");

  try {
    const config = oidcConfig(env);
    const { endpoints, keys } = await discover(config.issuer);
    const idToken = await exchangeCode(endpoints, config, { code, verifier: flow.verifier });
    const identity = await verifyIdToken(idToken, { issuer: config.issuer, clientId: config.clientId, nonce: flow.nonce }, keys);
    const { user } = await getServices().signIn.execute(identity);
    if (user.status === "waiting") return back(env, "waiting");

    const response = back(env);
    response.cookies.set(SESSION_COOKIE, await createSessionToken(env.SESSION_SECRET, user.id, Date.now()), {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookies(),
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
    response.cookies.set(ID_TOKEN_COOKIE, idToken, { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/", maxAge: SESSION_TTL_SECONDS });
    return response;
  } catch (error) {
    if (error instanceof AccountSuspendedError) return back(env, "suspended");
    if (error instanceof EmailInUseError) return back(env, "email");
    console.error("sign-in failed", error);
    return back(env, "failed");
  }
}
