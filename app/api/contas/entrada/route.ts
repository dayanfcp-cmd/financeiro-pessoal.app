// Entrada das faturas que chegam por e-mail.
// Quem chama é o script do Google Apps Script instalado na conta Google do dono
// (scripts/apps-script/contas.gs), com o cabeçalho x-contas-secret.
//
// GET  → lista os remetentes cadastrados nas contas fixas (o script só lê esses e-mails)
// POST → recebe um e-mail (corpo + PDFs em base64) e grava a fatura do mês
//
// Só aceita e-mail de remetente cadastrado em uma conta fixa ativa. Nunca paga nada.

import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { segredoConfere } from "@/lib/server/segredo";
import { lerCodigoPagamento, type CodigoPagamento } from "@/lib/util/codigo-pagamento";
import { registrarFatura, vencimentoNoMes } from "@/lib/data/faturas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type EmailRecebido = {
  messageId: string;
  remetente: string; // só o endereço
  assunto?: string;
  recebidoEm?: string; // ISO
  corpo: string; // texto puro
  pdfs?: { nome: string; base64: string }[];
};

function autorizado(req: NextRequest) {
  return segredoConfere(req.headers.get("x-contas-secret"), process.env.CONTAS_WEBHOOK_SECRET);
}

function donoId(): string | null {
  const id = process.env.CONTAS_USER_ID?.trim();
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

function enderecoDe(remetente: string): string {
  const m = remetente.match(/<([^>]+)>/);
  return (m ? m[1] : remetente).trim().toLowerCase();
}

async function textoDoPdf(base64: string): Promise<string> {
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length > 8 * 1024 * 1024) return "";
  // Na Vercel o pdf-parse precisa do worker carregado antes e do CanvasFactory
  // (sem isso ele falha só no servidor, e a fatura volta como "sem_codigo").
  const { getData, CanvasFactory } = await import("pdf-parse/worker");
  const { PDFParse } = await import("pdf-parse");
  PDFParse.setWorker(getData());
  const parser = new PDFParse({ data: buffer, CanvasFactory });
  try {
    const r = await parser.getText();
    return r.text ?? "";
  } finally {
    await parser.destroy();
  }
}

/** Junta o que veio no corpo com o que veio nos PDFs, sem trocar um dado bom por um pior. */
function combinar(a: CodigoPagamento, b: CodigoPagamento): CodigoPagamento {
  return {
    pix: a.pixValido ? a.pix : b.pixValido ? b.pix : a.pix ?? b.pix,
    pixValido: a.pixValido || b.pixValido,
    linha: a.linha ?? b.linha,
    valor: a.valor ?? b.valor,
    vencimento: a.vencimento ?? b.vencimento,
    beneficiario: a.beneficiario ?? b.beneficiario,
    referencia: a.referencia ?? b.referencia,
  };
}

export async function GET(req: NextRequest) {
  if (!autorizado(req)) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  const userId = donoId();
  if (!userId) return NextResponse.json({ error: "CONTAS_USER_ID não configurado." }, { status: 500 });

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("recurring_bills")
    .select("remetente_email")
    .eq("user_id", userId)
    .eq("ativo", true)
    .not("remetente_email", "is", null);
  if (error) return NextResponse.json({ error: "Falha ao ler as contas fixas." }, { status: 500 });

  const remetentes = Array.from(new Set((data ?? []).map((r) => String(r.remetente_email).toLowerCase())));
  return NextResponse.json({ remetentes });
}

export async function POST(req: NextRequest) {
  if (!autorizado(req)) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  const userId = donoId();
  if (!userId) return NextResponse.json({ error: "CONTAS_USER_ID não configurado." }, { status: 500 });

  let email: EmailRecebido;
  try {
    email = (await req.json()) as EmailRecebido;
  } catch {
    return NextResponse.json({ error: "Corpo inválido." }, { status: 400 });
  }
  if (!email?.messageId || !email?.remetente || typeof email.corpo !== "string") {
    return NextResponse.json({ error: "Faltam campos (messageId, remetente, corpo)." }, { status: 400 });
  }

  const admin = createAdminClient();
  const remetente = enderecoDe(email.remetente);

  // 1) só remetente cadastrado
  const { data: fixa } = await admin
    .from("recurring_bills")
    .select("id, nome, category_id, dia_vencimento")
    .eq("user_id", userId)
    .eq("ativo", true)
    .eq("remetente_email", remetente) // gravado sempre em minúsculas
    .maybeSingle();
  if (!fixa) return NextResponse.json({ status: "ignorado", motivo: "remetente não cadastrado" }, { status: 202 });

  // 2) o mesmo e-mail não entra duas vezes
  const { data: jaVeio } = await admin
    .from("commitments")
    .select("id")
    .eq("user_id", userId)
    .eq("email_message_id", email.messageId)
    .maybeSingle();
  if (jaVeio) return NextResponse.json({ status: "ja_existia", id: jaVeio.id });

  // 3) lê o corpo e, se faltar algo, os PDFs
  let lido = lerCodigoPagamento(email.corpo.slice(0, 200_000));
  const precisaPdf = !lido.pixValido && !lido.linha;
  let pdfFalhou = false;
  if ((precisaPdf || !lido.valor || !lido.vencimento) && email.pdfs?.length) {
    for (const pdf of email.pdfs.slice(0, 3)) {
      if (!/\.pdf$/i.test(pdf.nome)) continue;
      try {
        lido = combinar(lido, lerCodigoPagamento(await textoDoPdf(pdf.base64)));
      } catch (e) {
        // PDF ilegível: segue com o que tem, mas deixa rastro no log da Vercel
        pdfFalhou = true;
        console.error("contas/entrada: falha ao ler PDF", pdf.nome, e instanceof Error ? e.message : e);
      }
      if ((lido.pixValido || lido.linha) && lido.valor && lido.vencimento) break;
    }
  }

  if (!lido.pixValido && !lido.linha) {
    // Falha nossa ao ler o PDF: 503 faz o script tentar de novo na próxima hora
    if (pdfFalhou) {
      return NextResponse.json({ status: "pdf_ilegivel", motivo: "não consegui ler o PDF agora" }, { status: 503 });
    }
    return NextResponse.json({ status: "sem_codigo", motivo: "não achei Pix nem código de barras" }, { status: 422 });
  }
  if (!lido.valor) {
    return NextResponse.json({ status: "sem_valor", motivo: "não achei o valor" }, { status: 422 });
  }

  // sem vencimento escrito: usa o dia da conta fixa no mês em que o e-mail chegou
  let vencimento = lido.vencimento;
  if (!vencimento) {
    const base = email.recebidoEm ? new Date(email.recebidoEm) : new Date();
    vencimento = vencimentoNoMes(base.getFullYear(), base.getMonth() + 1, fixa.dia_vencimento);
  }

  try {
    const r = await registrarFatura(admin, userId, {
      nome: fixa.nome,
      valor: lido.valor,
      dataVencimento: vencimento,
      referencia: lido.referencia,
      categoryId: fixa.category_id,
      recurringBillId: fixa.id,
      pixCopiaCola: lido.pixValido ? lido.pix : null,
      linhaDigitavel: lido.linha,
      beneficiario: lido.beneficiario,
      origem: "email",
      emailMessageId: email.messageId,
    });
    return NextResponse.json({ status: r.acao, id: r.id, valor: lido.valor, vencimento });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "erro ao gravar";
    return NextResponse.json({ status: "erro", motivo: msg }, { status: 500 });
  }
}
