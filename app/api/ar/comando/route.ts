// POST /api/ar/comando — { deviceId, acao, valor? } liga, desliga, muda temperatura, modo, ventilação ou WindFree.
import { NextRequest, NextResponse } from "next/server";
import { NaoConectado, enviarComando, exigirModuloAr, type Acao } from "@/lib/server/smartthings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function validar(b: Record<string, unknown>): Acao | null {
  const v = b.valor;
  switch (b.acao) {
    case "ligar":
    case "desligar":
      return { acao: b.acao };
    case "temperatura":
      return typeof v === "number" && Number.isInteger(v) && v >= 16 && v <= 30 ? { acao: "temperatura", valor: v } : null;
    case "modo":
    case "ventilacao":
      return typeof v === "string" && /^[a-zA-Z]{2,20}$/.test(v) ? { acao: b.acao, valor: v } : null;
    case "windfree":
      return typeof v === "boolean" ? { acao: "windfree", valor: v } : null;
    default:
      return null;
  }
}

export async function POST(req: NextRequest) {
  const quem = await exigirModuloAr();
  if (!quem) return NextResponse.json({ error: "Sem acesso." }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const deviceId = typeof body.deviceId === "string" && /^[0-9a-f-]{36}$/i.test(body.deviceId) ? body.deviceId : null;
  const acao = validar(body);
  if (!deviceId || !acao) return NextResponse.json({ error: "Comando inválido." }, { status: 400 });
  try {
    await enviarComando(quem.householdId, deviceId, acao);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof NaoConectado) return NextResponse.json({ error: "Conecte o SmartThings de novo." }, { status: 409 });
    console.error("[ar] comando falhou", acao, err);
    return NextResponse.json({ error: "O ar não respondeu. Tente de novo." }, { status: 502 });
  }
}
