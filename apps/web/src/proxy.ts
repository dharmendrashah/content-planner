import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, readSessionToken } from "@/lib/auth";

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const secret = process.env["SESSION_SECRET"] ?? "";
  const userId = secret.length >= 32 ? await readSessionToken(request.cookies.get(SESSION_COOKIE)?.value, secret, Date.now()) : null;
  if (userId) return NextResponse.next();

  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  matcher: ["/((?!login|auth/|api/mcp|_next/static|_next/image|favicon.ico|fonts).*)"],
};
