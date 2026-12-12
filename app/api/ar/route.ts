// GET /api/ar — lista os ar-condicionados e o estado de cada um.
// DELETE /api/ar — desconecta o SmartThings desta casa.
import { NextResponse } from "next/server";
import { NaoConectado, desconectar, exigirModuloAr, listarAres } from "@/lib/server/smartthings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const quem = await exigirModuloAr();
  if (!quem) return NextResponse.json({ error: "Sem acesso." }, { status: 403 });
  try {
    return NextResponse.json({ conectado: true, ares: await listarAres(quem.householdId) });
  } catch (err) {
    if (err instanceof NaoConectado) return NextResponse.json({ conectado: false, ares: [] });
    console.error("[ar] listar falhou", err);
    return NextResponse.json({ error: "Não foi possível falar com o SmartThings agora." }, { status: 502 });
  }
}

export async function DELETE() {
  const quem = await exigirModuloAr();
  if (!quem) return NextResponse.json({ error: "Sem acesso." }, { status: 403 });
  await desconectar(quem.householdId);
  return NextResponse.json({ ok: true });
}
