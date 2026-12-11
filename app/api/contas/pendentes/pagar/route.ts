// POST /api/contas/pendentes/pagar — o assistente externo (Muse) marca uma conta como paga
// quando o dono avisa que pagou. Mesma chave do endpoint de leitura (CONTAS_API_KEY_MUSE).
//
// Corpo JSON: { "id": "<id da conta>", "data_pagamento": "AAAA-MM-DD" (opcional, padrão hoje) }
//
// Só muda o status da conta (pago + data). Não lança despesa em nenhuma conta bancária, porque o
// assistente não sabe de onde saiu o dinheiro. No app, "Desfazer" volta a conta para pendente.

import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { segredoConfere } from "@/lib/server/segredo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const semCache = { "Cache-Control": "no-store" };

function hojeSaoPaulo(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

export async function POST(req: NextRequest) {
  const chave =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? req.headers.get("x-api-key");
  if (!segredoConfere(chave, process.env.CONTAS_API_KEY_MUSE)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401, headers: semCache });
  }

  const userId = process.env.CONTAS_USER_ID?.trim();
  if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) {
    return NextResponse.json({ error: "Servidor sem CONTAS_USER_ID." }, { status: 500, headers: semCache });
  }

  let corpo: { id?: unknown; data_pagamento?: unknown };
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ error: "Corpo deve ser JSON." }, { status: 400, headers: semCache });
  }

  const id = typeof corpo.id === "string" ? corpo.id.trim() : "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "id inválido." }, { status: 400, headers: semCache });
  }

  const hoje = hojeSaoPaulo();
  let dataPagamento = hoje;
  if (corpo.data_pagamento !== undefined && corpo.data_pagamento !== null) {
    const d = String(corpo.data_pagamento);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d + "T12:00:00Z")) || d > hoje) {
      return NextResponse.json(
        { error: "data_pagamento deve ser AAAA-MM-DD e não pode ser no futuro." },
        { status: 400, headers: semCache }
      );
    }
    dataPagamento = d;
  }

  const admin = createAdminClient();
  const { data: k, error: errBusca } = await admin
    .from("commitments")
    .select("id, nome, valor, status")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (errBusca) return NextResponse.json({ error: "Falha ao ler a conta." }, { status: 500, headers: semCache });
  if (!k) return NextResponse.json({ error: "Conta não encontrada." }, { status: 404, headers: semCache });
  if (k.status === "pago") {
    return NextResponse.json(
      { ok: true, ja_estava_paga: true, id: k.id, descricao: k.nome },
      { headers: semCache }
    );
  }
  if (k.status !== "pendente") {
    return NextResponse.json({ error: "Essa conta não está pendente." }, { status: 409, headers: semCache });
  }

  const { error } = await admin
    .from("commitments")
    .update({ status: "pago", pago_em: dataPagamento })
    .eq("id", id)
    .eq("user_id", userId)
    .eq("status", "pendente");
  if (error) return NextResponse.json({ error: "Falha ao marcar como paga." }, { status: 500, headers: semCache });

  console.log(`[contas/pagar] conta ${id} marcada como paga pelo assistente em ${dataPagamento}`);
  return NextResponse.json(
    { ok: true, id: k.id, descricao: k.nome, valor: Number(k.valor), data_pagamento: dataPagamento },
    { headers: semCache }
  );
}
