// Regras da central de contas do mês, compartilhadas pela entrada manual (server action)
// e pela entrada por e-mail (rota /api/contas/entrada, que usa o cliente admin).
// Este arquivo NÃO é "use server": recebe o cliente Supabase de quem chama.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "crypto";
import { lerPix } from "@/lib/util/pix";
import { lerBoleto } from "@/lib/util/boleto";

export type OrigemConta = "manual" | "pdf" | "email" | "fixa";

export type EntradaFatura = {
  nome: string;
  valor: number;
  dataVencimento: string; // YYYY-MM-DD
  referencia?: string | null;
  categoryId?: string | null;
  recurringBillId?: string | null;
  pixCopiaCola?: string | null;
  linhaDigitavel?: string | null; // só dígitos
  beneficiario?: string | null;
  origem: OrigemConta;
  emailMessageId?: string | null;
};

export type ResultadoFatura = {
  id: string;
  acao: "criada" | "preencheu_fixa" | "atualizada" | "ja_existia";
};

/** Primeiro dia do mês da data (competência), ex.: 2026-12-10 → 2026-12-01. */
export function competenciaDe(data: string): string {
  return `${data.slice(0, 7)}-01`;
}

/** Dia de vencimento ajustado ao tamanho do mês (dia 31 em fevereiro vira 28 ou 29). */
export function vencimentoNoMes(ano: number, mes1a12: number, dia: number): string {
  const ultimo = new Date(Date.UTC(ano, mes1a12, 0)).getUTCDate();
  const d = Math.min(Math.max(dia, 1), ultimo);
  return `${ano}-${String(mes1a12).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Chave que impede a mesma fatura de entrar duas vezes (mesmo código de pagamento). */
export function dedupKeyFatura(e: Pick<EntradaFatura, "linhaDigitavel" | "pixCopiaCola" | "nome" | "dataVencimento" | "valor">): string {
  if (e.linhaDigitavel) return `linha:${e.linhaDigitavel}`;
  if (e.pixCopiaCola) {
    const h = createHash("sha256").update(e.pixCopiaCola.trim()).digest("hex").slice(0, 24);
    return `pix:${h}`;
  }
  const h = createHash("sha256")
    .update(`${e.nome.trim().toLowerCase()}|${e.dataVencimento}|${e.valor.toFixed(2)}`)
    .digest("hex")
    .slice(0, 24);
  return `conta:${h}`;
}

/** Confere o que dá para conferir antes de gravar. Lança erro com mensagem para o usuário. */
export function validarEntrada(e: EntradaFatura): EntradaFatura {
  const saida: EntradaFatura = { ...e, nome: e.nome.trim() };
  if (!saida.nome) throw new Error("Dê um nome para a conta.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(saida.dataVencimento)) throw new Error("Data de vencimento inválida.");
  if (!(saida.valor >= 0)) throw new Error("Valor inválido.");

  if (saida.pixCopiaCola) {
    const pix = lerPix(saida.pixCopiaCola);
    if (!pix || !pix.crcValido) throw new Error("O código Pix não confere. Copie de novo da fatura.");
    saida.pixCopiaCola = pix.codigo;
    if (!saida.beneficiario && pix.beneficiario) saida.beneficiario = pix.beneficiario;
    if (!saida.valor && pix.valor) saida.valor = pix.valor;
  }
  if (saida.linhaDigitavel) {
    const dig = saida.linhaDigitavel.replace(/\D/g, "");
    const b = lerBoleto(dig);
    if (!b) throw new Error("O código de barras não confere. Confira os números.");
    saida.linhaDigitavel = dig;
  }
  return saida;
}

/**
 * Grava uma fatura do mês. Se ela é de uma conta fixa e o lugar daquele mês está
 * "aguardando fatura", preenche esse lugar em vez de criar outra linha.
 */
export async function registrarFatura(
  client: SupabaseClient,
  userId: string,
  entrada: EntradaFatura,
  sourceId: string | null = null
): Promise<ResultadoFatura> {
  const e = validarEntrada(entrada);
  const dedupKey = dedupKeyFatura(e);
  const competencia = competenciaDe(e.dataVencimento);

  const dados = {
    nome: e.nome,
    valor: e.valor,
    data_vencimento: e.dataVencimento,
    referencia: e.referencia ?? null,
    category_id: e.categoryId ?? null,
    pix_copia_cola: e.pixCopiaCola ?? null,
    linha_digitavel: e.linhaDigitavel ?? null,
    beneficiario: e.beneficiario ?? null,
    origem: e.origem,
    email_message_id: e.emailMessageId ?? null,
    aguardando_fatura: false,
  };

  // 1) a mesma fatura já entrou antes (pelo código de pagamento)?
  const { data: existente } = await client
    .from("commitments")
    .select("id, status")
    .eq("user_id", userId)
    .eq("dedup_key", dedupKey)
    .maybeSingle();
  if (existente) return { id: existente.id, acao: "ja_existia" };

  // 2) conta fixa: preenche o lugar do mês, se ainda não foi pago
  if (e.recurringBillId) {
    const { data: lugar } = await client
      .from("commitments")
      .select("id, status, category_id")
      .eq("user_id", userId)
      .eq("recurring_bill_id", e.recurringBillId)
      .eq("competencia", competencia)
      .maybeSingle();

    if (lugar && lugar.status !== "pago" && lugar.status !== "cancelado") {
      const { error } = await client
        .from("commitments")
        .update({
          ...dados,
          category_id: dados.category_id ?? lugar.category_id,
          status: "pendente",
          dedup_key: dedupKey,
        })
        .eq("id", lugar.id);
      if (error) throw error;
      return { id: lugar.id, acao: "preencheu_fixa" };
    }
  }

  // 3) conta nova (avulsa, ou fixa cujo lugar do mês já foi pago)
  const { data: nova, error } = await client
    .from("commitments")
    .insert({
      ...dados,
      user_id: userId,
      source_id: sourceId,
      status: "pendente",
      dedup_key: dedupKey,
      competencia,
      // só liga à conta fixa se o mês ainda não tem lugar, para não bater no índice único
      recurring_bill_id: null,
    })
    .select("id")
    .single();
  if (error) throw error;
  return { id: nova.id, acao: "criada" };
}

type ContaFixa = {
  id: string;
  nome: string;
  category_id: string | null;
  dia_vencimento: number;
  valor_estimado: number | null;
};

/**
 * Cria, para o mês informado, um lugar "aguardando fatura" para cada conta fixa ativa
 * que ainda não tem conta naquele mês. Pode rodar várias vezes sem duplicar.
 */
export async function garantirContasDoMes(
  client: SupabaseClient,
  userId: string,
  ano: number,
  mes1a12: number
): Promise<number> {
  const { data: fixas, error } = await client
    .from("recurring_bills")
    .select("id, nome, category_id, dia_vencimento, valor_estimado")
    .eq("user_id", userId)
    .eq("ativo", true);
  if (error) throw error;
  if (!fixas?.length) return 0;

  const competencia = `${ano}-${String(mes1a12).padStart(2, "0")}-01`;

  // pula as fixas que já têm conta neste mês (o lugar pode ter sido preenchido pela fatura
  // real e trocado de dedup_key, então a checagem é por conta fixa + competência)
  const { data: jaTem, error: errJa } = await client
    .from("commitments")
    .select("recurring_bill_id")
    .eq("user_id", userId)
    .eq("competencia", competencia)
    .not("recurring_bill_id", "is", null);
  if (errJa) throw errJa;
  const ocupadas = new Set((jaTem ?? []).map((r) => r.recurring_bill_id as string));
  const faltando = (fixas as ContaFixa[]).filter((f) => !ocupadas.has(f.id));
  if (!faltando.length) return 0;

  const linhas = faltando.map((f) => ({
    user_id: userId,
    nome: f.nome,
    category_id: f.category_id,
    valor: Number(f.valor_estimado ?? 0),
    data_vencimento: vencimentoNoMes(ano, mes1a12, f.dia_vencimento),
    status: "pendente",
    origem: "fixa",
    aguardando_fatura: true,
    recurring_bill_id: f.id,
    competencia,
    dedup_key: `fixa:${f.id}:${competencia.slice(0, 7)}`,
  }));

  const { data: criadas, error: errIns } = await client
    .from("commitments")
    .upsert(linhas, { onConflict: "user_id,dedup_key", ignoreDuplicates: true })
    .select("id");
  if (errIns) throw errIns;
  return criadas?.length ?? 0;
}
