// GET /api/ar/conectar — manda para o login do SmartThings (OAuth).
import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { AUTHORIZE_URL, ESCOPOS, credenciais, exigirModuloAr, redirectUri } from "@/lib/server/smartthings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const quem = await exigirModuloAr();
  if (!quem) return NextResponse.redirect(new URL("/", req.url));
  const c = credenciais();
  if (!c) return NextResponse.redirect(new URL("/ar?erro=config", req.url));

  const state = randomBytes(24).toString("hex");
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set("client_id", c.id);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", ESCOPOS);
  url.searchParams.set("redirect_uri", redirectUri(req.nextUrl.origin));
  url.searchParams.set("state", state);

  const res = NextResponse.redirect(url);
  res.cookies.set("st_oauth_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/ar", maxAge: 600 });
  return res;
}
