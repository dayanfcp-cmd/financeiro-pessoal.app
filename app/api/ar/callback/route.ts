// GET /api/ar/callback — volta do login do SmartThings; troca o código pelos tokens.
import { NextRequest, NextResponse } from "next/server";
import { exigirModuloAr, redirectUri, trocarCodigo } from "@/lib/server/smartthings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const voltar = (q: string) => {
    const res = NextResponse.redirect(new URL(`/ar?${q}`, req.url));
    res.cookies.delete({ name: "st_oauth_state", path: "/api/ar" });
    return res;
  };
  const quem = await exigirModuloAr();
  if (!quem) return NextResponse.redirect(new URL("/", req.url));

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const esperado = req.cookies.get("st_oauth_state")?.value;
  if (!code || !state || !esperado || state !== esperado) return voltar("erro=login");

  try {
    await trocarCodigo(quem.householdId, quem.userId, code, redirectUri(req.nextUrl.origin));
    return voltar("conectado=1");
  } catch (err) {
    console.error("[ar] troca do código falhou", err);
    return voltar("erro=login");
  }
}
