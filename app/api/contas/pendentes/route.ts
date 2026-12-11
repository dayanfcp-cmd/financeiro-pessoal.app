// GET /api/contas/pendentes — somente leitura, para um assistente externo consultar as contas.
// Protegido por uma chave própria (CONTAS_API_KEY_MUSE), separada dos outros segredos:
// trocar essa chave não afeta o script do e-mail nem os avisos.
//
// Cabeçalho: Authorization: Bearer <chave>   (ou x-api-key: <chave>)
//
// Devolve só as contas pendentes do dono (CONTAS_USER_ID), com campos mínimos e o código de
// pagamento (Pix copia e cola e linha digitável), que o dono pediu para receber no WhatsApp.
// ?dias=N (0 a 60): só as que vencem até hoje+N, mais as vencidas. Sem o parâmetro, todas.
// Descrição OpenAPI (sem segredo) em /api/contas/pendentes/openapi.
// Não devolve contas bancárias, comprovantes nem nada das fontes.

import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { segredoConfere } from "@/lib/server/segredo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function hojeSaoPaulo(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

function diasEntre(de: string, ate: string): number {
  return Math.round((Date.parse(ate + "T12:00:00Z") - Date.parse(de + "T12:00:00Z")) / 86_400_000);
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

  const diasParam = req.nextUrl.searchParams.get("dias");
  let dias: number | null = null;
  if (diasParam !== null) {
    dias = Number(diasParam);
    if (!Number.isInteger(dias) || dias < 0 || dias > 60) {
      return NextResponse.json({ error: "dias deve ser um inteiro de 0 a 60." }, { status: 400 });
    }
  }

  const hoje = hojeSaoPaulo();
  const admin = createAdminClient();
  let consulta = admin
    .from("commitments")
    .select("id, nome, valor, data_vencimento, aguardando_fatura, pix_copia_cola, linha_digitavel, updated_at")
    .eq("user_id", userId)
    .eq("status", "pendente");
  if (dias !== null) {
    const limite = new Date(hoje + "T12:00:00Z");
    limite.setUTCDate(limite.getUTCDate() + dias);
    consulta = consulta.lte("data_vencimento", limite.toISOString().slice(0, 10));
  }
  const { data, error } = await consulta.order("data_vencimento", { ascending: true }).limit(200);
  if (error) return NextResponse.json({ error: "Falha ao ler as contas." }, { status: 500 });

  const base = (process.env.APP_URL || req.nextUrl.origin).replace(/\/+$/, "");
  const link = `${base}/financeiro?aba=pagar`;

  const contas = (data ?? []).map((k) => ({
    id: k.id as string,
    descricao: k.nome as string,
    valor: Number(k.valor),
    data_vencimento: k.data_vencimento as string,
    // negativo = vencida há N dias; 0 = vence hoje
    dias_para_vencer: diasEntre(hoje, k.data_vencimento as string),
    // pendente | vencida | aguardando_fatura (conta fixa cuja fatura ainda não chegou; valor é estimado)
    status: k.aguardando_fatura ? "aguardando_fatura" : (k.data_vencimento as string) < hoje ? "vencida" : "pendente",
    // código para copiar e pagar no banco (null quando a fatura ainda não chegou)
    pix_copia_cola: (k.pix_copia_cola as string | null) ?? null,
    linha_digitavel: (k.linha_digitavel as string | null) ?? null,
    // abre a tela A Pagar no app (exige login)
    link_pagamento: link,
    atualizado_em: k.updated_at as string,
  }));

  return NextResponse.json(
    { hoje, contas, total: contas.reduce((a, c) => a + c.valor, 0), gerado_em: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } }
  );
}
