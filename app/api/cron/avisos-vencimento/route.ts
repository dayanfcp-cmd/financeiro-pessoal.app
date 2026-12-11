// Rodado 1 vez por dia pelo agendador da Vercel (vercel.json → crons).
// 1) cria os lugares "aguardando fatura" das contas fixas do mês
// 2) avisa no celular: 3 dias antes, no dia e no dia seguinte ao vencimento
// Cada aviso é registrado em commitment_alerts para não repetir.

import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { segredoConfere } from "@/lib/server/segredo";
import { enviarParaUsuario, pushConfigurado } from "@/lib/server/push";
import { garantirContasDoMes } from "@/lib/data/faturas";
import { fmtBRL } from "@/lib/util/format";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Tipo = "3dias" | "hoje" | "vencida";

/** Data de hoje no fuso de São Paulo, como YYYY-MM-DD. */
function hojeSaoPaulo(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

function somarDias(iso: string, dias: number): string {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!segredoConfere(auth, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const admin = createAdminClient();
  const hoje = hojeSaoPaulo();
  const [ano, mes, dia] = hoje.split("-").map(Number);

  // 1) lugares do mês para quem tem contas fixas
  const { data: donos } = await admin.from("recurring_bills").select("user_id").eq("ativo", true);
  const usuarios = Array.from(new Set((donos ?? []).map((d) => d.user_id as string)));
  let lugares = 0;
  for (const u of usuarios) {
    try {
      lugares += await garantirContasDoMes(admin, u, ano, mes);
      // na última semana do mês, o mês seguinte também: uma fixa do dia 3 precisa existir antes
      // da virada para o aviso de 3 dias antes e para o Muse (/api/contas/pendentes). Só a partir
      // do dia 24 para não somar as contas do mês seguinte no "A pagar" da tela Início o mês todo.
      if (dia >= 24) {
        lugares += await garantirContasDoMes(admin, u, mes === 12 ? ano + 1 : ano, mes === 12 ? 1 : mes + 1);
      }
    } catch {
      /* segue para o próximo */
    }
  }

  if (!pushConfigurado()) return NextResponse.json({ lugares, avisos: 0, motivo: "VAPID não configurado" });

  // 2) avisos
  const alvos: { tipo: Tipo; data: string }[] = [
    { tipo: "3dias", data: somarDias(hoje, 3) },
    { tipo: "hoje", data: hoje },
    { tipo: "vencida", data: somarDias(hoje, -1) },
  ];

  let avisos = 0;
  for (const alvo of alvos) {
    const { data: contas } = await admin
      .from("commitments")
      .select("id, user_id, nome, valor, data_vencimento, aguardando_fatura")
      .eq("status", "pendente")
      .eq("data_vencimento", alvo.data);

    for (const k of contas ?? []) {
      // registra antes de enviar; se já existe, este aviso já saiu
      const { error: dup } = await admin
        .from("commitment_alerts")
        .insert({ commitment_id: k.id, tipo: alvo.tipo });
      if (dup) continue;

      const valor = Number(k.valor) > 0 ? ` (${fmtBRL(Number(k.valor))})` : "";
      const aviso =
        k.aguardando_fatura
          ? {
              titulo: alvo.tipo === "vencida" ? `${k.nome} passou do vencimento` : `${k.nome} vence ${alvo.tipo === "hoje" ? "hoje" : "em 3 dias"}`,
              corpo: "A fatura ainda não chegou. Cole o Pix ou o código no app para ter tudo à mão.",
            }
          : alvo.tipo === "3dias"
            ? { titulo: `${k.nome} vence em 3 dias`, corpo: `Pix e código prontos no app${valor}.` }
            : alvo.tipo === "hoje"
              ? { titulo: `${k.nome} vence hoje`, corpo: `Toque para copiar o Pix ou o código${valor}.` }
              : { titulo: `${k.nome} venceu ontem`, corpo: `Se já pagou, marque como paga no app${valor}.` };

      try {
        avisos += await enviarParaUsuario(admin, k.user_id, {
          ...aviso,
          tag: `conta-${k.id}`,
          url: "/financeiro",
        });
      } catch {
        await admin.from("commitment_alerts").delete().eq("commitment_id", k.id).eq("tipo", alvo.tipo);
      }
    }
  }

  return NextResponse.json({ lugares, avisos, hoje });
}
