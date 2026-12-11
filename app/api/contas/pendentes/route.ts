// GET /api/contas/pendentes — somente leitura, para um assistente externo consultar as contas.
// Protegido por uma chave própria (CONTAS_API_KEY_MUSE), separada dos outros segredos:
// trocar essa chave não afeta o script do e-mail nem os avisos.
//
// Cabeçalho: Authorization: Bearer <chave>   (ou x-api-key: <chave>)
//
// Devolve só as contas pendentes do dono (CONTAS_USER_ID), com campos mínimos.
// Não devolve Pix, código de barras, contas bancárias, comprovantes nem nada das fontes.

import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { segredoConfere } from "@/lib/server/segredo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function hojeSaoPaulo(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

export async function GET(req: NextRequest) {
  const chave =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? req.headers.get("x-api-key");
  if (!segredoConfere(chave, process.env.CONTAS_API_KEY_MUSE)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const userId = process.env.CONTAS_USER_ID?.trim();
  if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) {
    return NextResponse.json({ error: "Servidor sem CONTAS_USER_ID." }, { status: 500 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("commitments")
    .select("id, nome, valor, data_vencimento, aguardando_fatura, updated_at")
    .eq("user_id", userId)
    .eq("status", "pendente")
    .order("data_vencimento", { ascending: true })
    .limit(200);
  if (error) return NextResponse.json({ error: "Falha ao ler as contas." }, { status: 500 });

  const hoje = hojeSaoPaulo();
  const base = (process.env.APP_URL || req.nextUrl.origin).replace(/\/+$/, "");
  const link = `${base}/financeiro?aba=pagar`;

  const contas = (data ?? []).map((k) => ({
    id: k.id as string,
    descricao: k.nome as string,
    valor: Number(k.valor),
    data_vencimento: k.data_vencimento as string,
    // pendente | vencida | aguardando_fatura (conta fixa cuja fatura ainda não chegou; valor é estimado)
    status: k.aguardando_fatura ? "aguardando_fatura" : (k.data_vencimento as string) < hoje ? "vencida" : "pendente",
    // abre a tela A Pagar no app (exige login); o código de pagamento não sai daqui
    link_pagamento: link,
    atualizado_em: k.updated_at as string,
  }));

  return NextResponse.json(
    { contas, total: contas.reduce((a, c) => a + c.valor, 0), gerado_em: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } }
  );
}
