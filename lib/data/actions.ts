"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { randomUUID } from "crypto";
import { normalizar } from "@/lib/util/normalizar";
import { registrarFatura, garantirContasDoMes } from "@/lib/data/faturas";
import { lerPix, encontrarPix } from "@/lib/util/pix";
import { lerBoleto, encontrarLinhaDigitavel } from "@/lib/util/boleto";

/** Gera a dedup_key para um lançamento manual — determinística por conta+data+valor+descrição. */
function dedupKeyManual(accountId: string, data: string, valor: number, desc: string) {
  const norm = normalizar(desc);
  return `manual:${accountId}:${data}:${valor.toFixed(2)}:${norm}:${randomUUID().slice(0, 8)}`;
  // o sufixo aleatório evita colisão em lançamentos manuais repetidos de propósito (ex.: dois cafés
  // iguais no mesmo dia); a deduplicação "de verdade" (sem sufixo) entra na etapa de importação.
}

export async function criarTransacao(input: {
  tipo: "receita" | "despesa";
  valor: number;
  descricao: string;
  data: string; // YYYY-MM-DD
  categoryId: string | null;
  contaOuCartaoId: string;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  const { data: source } = await supabase
    .from("sources")
    .select("id")
    .eq("tipo", "manual")
    .limit(1)
    .maybeSingle();

  const { error } = await supabase.from("transactions").insert({
    user_id: user.id,
    account_id: input.contaOuCartaoId,
    data: input.data,
    valor: input.valor,
    tipo: input.tipo,
    descricao_original: input.descricao,
    descricao_normalizada: normalizar(input.descricao),
    category_id: input.categoryId,
    source_id: source?.id ?? null,
    dedup_key: dedupKeyManual(input.contaOuCartaoId, input.data, input.valor, input.descricao),
    status: "efetivada",
  });

  if (error) throw error;
  revalidatePath("/");
}

/** Transferência entre contas próprias: grava DOIS lançamentos ligados, neutros no resultado. */
export async function criarTransferencia(input: {
  valor: number;
  descricao: string;
  data: string;
  contaDeId: string;
  contaParaId: string;
}) {
  if (input.contaDeId === input.contaParaId) {
    throw new Error("Escolha contas diferentes para a transferência.");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  const { data: source } = await supabase
    .from("sources")
    .select("id")
    .eq("tipo", "manual")
    .limit(1)
    .maybeSingle();

  const transferGroupId = randomUUID();
  const desc = input.descricao || "Transferência";

  const { error } = await supabase.from("transactions").insert([
    {
      user_id: user.id,
      account_id: input.contaDeId,
      data: input.data,
      valor: input.valor,
      tipo: "transferencia",
      descricao_original: `${desc} (saída)`,
      descricao_normalizada: normalizar(desc),
      category_id: null,
      source_id: source?.id ?? null,
      dedup_key: dedupKeyManual(input.contaDeId, input.data, input.valor, desc + ":saida"),
      transfer_group_id: transferGroupId,
      status: "efetivada",
    },
    {
      user_id: user.id,
      account_id: input.contaParaId,
      data: input.data,
      valor: input.valor,
      tipo: "transferencia",
      descricao_original: `${desc} (entrada)`,
      descricao_normalizada: normalizar(desc),
      category_id: null,
      source_id: source?.id ?? null,
      dedup_key: dedupKeyManual(input.contaParaId, input.data, input.valor, desc + ":entrada"),
      transfer_group_id: transferGroupId,
      status: "efetivada",
    },
  ]);

  if (error) throw error;
  revalidatePath("/");
}

export async function criarConta(input: {
  nome: string;
  tipo: "corrente" | "poupanca" | "carteira" | "investimento";
  saldoInicial: number;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  const { error } = await supabase.from("accounts").insert({
    user_id: user.id,
    nome: input.nome,
    tipo: input.tipo,
    saldo_inicial: input.saldoInicial,
  });
  if (error) throw error;
  revalidatePath("/");
}

export async function criarCartao(input: {
  nome: string;
  limite: number;
  diaFechamento: number;
  diaVencimento: number;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  const { data: account, error: accError } = await supabase
    .from("accounts")
    .insert({ user_id: user.id, nome: input.nome, tipo: "cartao" })
    .select("id")
    .single();
  if (accError) throw accError;

  const { error: cardError } = await supabase.from("cards").insert({
    user_id: user.id,
    account_id: account.id,
    limite: input.limite,
    dia_fechamento: input.diaFechamento,
    dia_vencimento: input.diaVencimento,
  });
  if (cardError) throw cardError;
  revalidatePath("/");
}

export async function sair() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/");
}

/* ===================== Importação de extrato (OFX/CSV) ===================== */

export interface TransacaoClassificada {
  data: string;
  valor: number;
  tipo: "receita" | "despesa";
  descricao: string;
  dedupKey: string;
  classificacao: "nova" | "existente";
}

/** Recebe as transações já parseadas (client-side) e classifica novas x já existentes, sem gravar nada ainda. */
export async function analisarExtrato(
  accountId: string,
  transacoes: { data: string; valor: number; tipo: "receita" | "despesa"; descricao: string; fitid: string | null }[]
): Promise<TransacaoClassificada[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  // Numera as ocorrências repetidas (mesma data+valor+descrição) pela ORDEM em que aparecem
  // no próprio arquivo — não por contagem no banco. Como o banco sempre exporta as transações
  // de um dia na mesma ordem, a mesma transação cai no mesmo número de ordem em qualquer
  // arquivo que a contenha, mesmo em janelas de datas sobrepostas.
  const ordinalNoArquivo = new Map<string, number>();
  const dedupKeys: string[] = transacoes.map((t) => {
    if (t.fitid) return `extrato:ofx:${accountId}:${t.fitid}`;
    const chave = `${t.data}|${t.valor.toFixed(2)}|${normalizar(t.descricao)}`;
    const usados = ordinalNoArquivo.get(chave) ?? 0;
    ordinalNoArquivo.set(chave, usados + 1);
    return `extrato:csv:${accountId}:${chave}:${usados + 1}`;
  });

  const { data: existentesNoBanco } = await supabase
    .from("transactions")
    .select("dedup_key")
    .eq("account_id", accountId)
    .in("dedup_key", dedupKeys);
  const setExistentes = new Set((existentesNoBanco ?? []).map((r) => r.dedup_key));

  return transacoes.map((t, i) => ({
    ...t,
    dedupKey: dedupKeys[i],
    classificacao: setExistentes.has(dedupKeys[i]) ? "existente" as const : "nova" as const,
  }));
}

/** Grava efetivamente as transações marcadas como novas. */
export async function confirmarImportacaoExtrato(
  accountId: string,
  transacoes: TransacaoClassificada[]
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  const { data: source } = await supabase
    .from("sources")
    .select("id")
    .eq("tipo", "arquivo")
    .limit(1)
    .maybeSingle();

  let sourceId = source?.id ?? null;
  if (!sourceId) {
    const { data: novaSource } = await supabase
      .from("sources")
      .insert({ user_id: user.id, tipo: "arquivo", descricao: "Importação de extrato" })
      .select("id")
      .single();
    sourceId = novaSource?.id ?? null;
  }

  const novas = transacoes.filter((t) => t.classificacao === "nova");
  if (novas.length === 0) return { inseridas: 0 };

  const linhas = novas.map((t) => ({
    user_id: user.id,
    account_id: accountId,
    data: t.data,
    valor: t.valor,
    tipo: t.tipo,
    descricao_original: t.descricao,
    descricao_normalizada: normalizar(t.descricao),
    dedup_key: t.dedupKey,
    source_id: sourceId,
    status: "efetivada" as const,
  }));

  const { error } = await supabase.from("transactions").upsert(linhas, {
    onConflict: "user_id,account_id,dedup_key",
    ignoreDuplicates: true,
  });
  if (error) throw error;

  revalidatePath("/");
  return { inseridas: novas.length };
}

/* ===================== Compromissos (A Pagar) ===================== */

export async function marcarComoPago(commitmentId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  const { data: k, error: fetchErr } = await supabase
    .from("commitments")
    .select("*")
    .eq("id", commitmentId)
    .single();
  if (fetchErr || !k) throw new Error("Compromisso não encontrado.");

  // conta padrão (a primeira conta corrente ativa) para registrar a despesa
  const { data: conta } = await supabase
    .from("accounts")
    .select("id")
    .neq("tipo", "cartao")
    .limit(1)
    .maybeSingle();

  const { data: source } = await supabase
    .from("sources")
    .select("id")
    .eq("tipo", "manual")
    .limit(1)
    .maybeSingle();

  let matchedTxId: string | null = null;
  if (conta) {
    const { data: tx } = await supabase
      .from("transactions")
      .insert({
        user_id: user.id,
        account_id: conta.id,
        data: new Date().toISOString().slice(0, 10),
        valor: k.valor,
        tipo: "despesa",
        descricao_original: k.nome,
        descricao_normalizada: k.nome.toUpperCase(),
        category_id: k.category_id,
        source_id: source?.id ?? null,
        dedup_key: `pagamento-compromisso:${k.id}:${randomUUID().slice(0, 8)}`,
        status: "efetivada",
      })
      .select("id")
      .single();
    matchedTxId = tx?.id ?? null;
  }

  const { error } = await supabase
    .from("commitments")
    .update({ status: "pago", matched_transaction_id: matchedTxId })
    .eq("id", commitmentId);
  if (error) throw error;
  revalidatePath("/");
}

/** Cria ou atualiza (por dedup_key) um compromisso a partir de uma fatura importada. */
export async function importarCompromissoFatura(input: {
  nome: string;
  valor: number;
  dataVencimento: string; // YYYY-MM-DD
  referencia: string | null;
  categoriaNome: string; // ex.: "Energia" — busca a subcategoria dentro de Casa
  dedupKey: string;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  const { data: cat } = await supabase
    .from("categories")
    .select("id")
    .eq("nome", input.categoriaNome)
    .limit(1)
    .maybeSingle();

  const { data: source } = await supabase
    .from("sources")
    .select("id")
    .eq("tipo", "consumo")
    .limit(1)
    .maybeSingle();

  let sourceId = source?.id ?? null;
  if (!sourceId) {
    const { data: novaSource } = await supabase
      .from("sources")
      .insert({ user_id: user.id, tipo: "consumo", descricao: "Fatura importada" })
      .select("id")
      .single();
    sourceId = novaSource?.id ?? null;
  }

  const { error } = await supabase.from("commitments").upsert(
    {
      user_id: user.id,
      nome: input.nome,
      category_id: cat?.id ?? null,
      valor: input.valor,
      data_vencimento: input.dataVencimento,
      referencia: input.referencia,
      source_id: sourceId,
      status: "pendente",
      dedup_key: input.dedupKey,
    },
    { onConflict: "user_id,dedup_key" }
  );
  if (error) throw error;
  revalidatePath("/");
}

/* ===================== Central de contas do mês ===================== */

/** Diz se um texto colado é um Pix copia e cola ou um código de barras/linha digitável. */
function separarCodigo(codigo: string | null | undefined): { pix: string | null; linha: string | null } {
  const bruto = (codigo ?? "").trim();
  if (!bruto) return { pix: null, linha: null };
  const pix = lerPix(bruto) ?? encontrarPix(bruto);
  if (pix) return { pix: pix.codigo, linha: null };
  const dig = bruto.replace(/\D/g, "");
  if (lerBoleto(dig)) return { pix: null, linha: dig };
  const achada = encontrarLinhaDigitavel(bruto);
  if (achada) return { pix: null, linha: achada };
  throw new Error("Não reconheci o código. Cole o Pix copia e cola ou os números do boleto.");
}

/** Adiciona (ou completa) uma conta do mês digitada ou colada pelo usuário. */
export async function salvarConta(input: {
  nome: string;
  valor: number;
  dataVencimento: string;
  codigo?: string | null; // Pix copia e cola ou linha digitável
  pixCopiaCola?: string | null;
  linhaDigitavel?: string | null;
  categoryId?: string | null;
  recurringBillId?: string | null;
  referencia?: string | null;
  origem?: "manual" | "pdf";
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  const separado = separarCodigo(input.codigo);
  const resultado = await registrarFatura(supabase, user.id, {
    nome: input.nome,
    valor: input.valor,
    dataVencimento: input.dataVencimento,
    referencia: input.referencia ?? null,
    categoryId: input.categoryId ?? null,
    recurringBillId: input.recurringBillId ?? null,
    pixCopiaCola: input.pixCopiaCola ?? separado.pix,
    linhaDigitavel: input.linhaDigitavel ?? separado.linha,
    origem: input.origem ?? "manual",
  });
  revalidatePath("/");
  return resultado;
}

/**
 * Registra que o usuário JÁ pagou a conta (o app nunca paga): lança a despesa na conta
 * de onde saiu o dinheiro e, se houver, liga o comprovante.
 */
export async function registrarPagamento(input: {
  commitmentId: string;
  accountId: string;
  data: string; // YYYY-MM-DD do pagamento
  valorPago?: number | null; // se diferente do previsto (juros, multa)
  receiptPath?: string | null; // arquivo já enviado ao bucket "comprovantes"
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  const { data: k, error: fetchErr } = await supabase
    .from("commitments")
    .select("*")
    .eq("id", input.commitmentId)
    .single();
  if (fetchErr || !k) throw new Error("Conta não encontrada.");
  if (k.status === "pago") throw new Error("Essa conta já está marcada como paga.");

  const valor = Number(input.valorPago ?? k.valor);
  if (!(valor > 0)) throw new Error("Informe o valor pago.");

  const { data: source } = await supabase
    .from("sources")
    .select("id")
    .eq("tipo", "manual")
    .limit(1)
    .maybeSingle();

  const { data: tx, error: txErr } = await supabase
    .from("transactions")
    .insert({
      user_id: user.id,
      account_id: input.accountId,
      data: input.data,
      valor,
      tipo: "despesa",
      descricao_original: k.nome,
      descricao_normalizada: k.nome.toUpperCase(),
      category_id: k.category_id,
      source_id: source?.id ?? null,
      dedup_key: `pagamento-compromisso:${k.id}`,
      status: "efetivada",
    })
    .select("id")
    .single();
  if (txErr) throw txErr;

  let receiptId: string | null = null;
  if (input.receiptPath) {
    const { data: r, error: rErr } = await supabase
      .from("receipts")
      .insert({
        user_id: user.id,
        storage_path: input.receiptPath,
        transaction_id: tx.id,
        valor,
        data: input.data,
        estabelecimento: k.beneficiario ?? k.nome,
      })
      .select("id")
      .single();
    if (rErr) throw rErr;
    receiptId = r.id;
  }

  const { error } = await supabase
    .from("commitments")
    .update({
      status: "pago",
      matched_transaction_id: tx.id,
      account_id: input.accountId,
      pago_em: input.data,
      receipt_id: receiptId,
    })
    .eq("id", k.id);
  if (error) throw error;
  revalidatePath("/");
}

/** Desfaz um "Já paguei" feito por engano: apaga a despesa lançada e volta a conta para pendente. */
export async function desfazerPagamento(commitmentId: string) {
  const supabase = await createClient();
  const { data: k, error: fetchErr } = await supabase
    .from("commitments")
    .select("id, matched_transaction_id, receipt_id")
    .eq("id", commitmentId)
    .single();
  if (fetchErr || !k) throw new Error("Conta não encontrada.");
  if (k.receipt_id) await supabase.from("receipts").update({ transaction_id: null }).eq("id", k.receipt_id);
  if (k.matched_transaction_id) await supabase.from("transactions").delete().eq("id", k.matched_transaction_id);
  const { error } = await supabase
    .from("commitments")
    .update({ status: "pendente", matched_transaction_id: null, pago_em: null, receipt_id: null })
    .eq("id", commitmentId);
  if (error) throw error;
  revalidatePath("/");
}

/** Remove uma conta do mês da lista (fica como cancelada, sem apagar). */
export async function cancelarConta(commitmentId: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("commitments").update({ status: "cancelado" }).eq("id", commitmentId);
  if (error) throw error;
  revalidatePath("/");
}

/** Cria os lugares "aguardando fatura" das contas fixas para um mês. */
export async function prepararMes(ano: number, mes1a12: number) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");
  const n = await garantirContasDoMes(supabase, user.id, ano, mes1a12);
  if (n > 0) revalidatePath("/");
  return n;
}

/* ----- Contas fixas ----- */

export async function salvarContaFixa(input: {
  id?: string | null;
  nome: string;
  diaVencimento: number;
  valorEstimado: number | null;
  forma: "pix" | "boleto" | "debito_automatico" | "outro";
  categoryId: string | null;
  remetenteEmail: string | null;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  const nome = input.nome.trim();
  if (!nome) throw new Error("Dê um nome para a conta fixa.");
  const dia = Math.round(input.diaVencimento);
  if (!(dia >= 1 && dia <= 31)) throw new Error("O dia de vencimento vai de 1 a 31.");
  const email = input.remetenteEmail?.trim().toLowerCase() || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("E-mail do remetente inválido.");

  const dados = {
    nome,
    dia_vencimento: dia,
    valor_estimado: input.valorEstimado,
    forma: input.forma,
    category_id: input.categoryId,
    remetente_email: email,
  };

  if (input.id) {
    const { error } = await supabase.from("recurring_bills").update(dados).eq("id", input.id);
    if (error) throw error;
  } else {
    const { error } = await supabase.from("recurring_bills").insert({ ...dados, user_id: user.id });
    if (error) throw error;
  }

  // já cria o lugar do mês atual
  const hoje = new Date();
  await garantirContasDoMes(supabase, user.id, hoje.getFullYear(), hoje.getMonth() + 1);
  revalidatePath("/");
}

export async function desativarContaFixa(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("recurring_bills").update({ ativo: false }).eq("id", id);
  if (error) throw error;
  // tira da lista os lugares ainda vazios dessa conta fixa
  await supabase
    .from("commitments")
    .update({ status: "cancelado" })
    .eq("recurring_bill_id", id)
    .eq("aguardando_fatura", true)
    .eq("status", "pendente");
  revalidatePath("/");
}

/* ----- Notificações no celular ----- */

export async function salvarInscricaoPush(input: { endpoint: string; p256dh: string; auth: string; userAgent?: string | null }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");
  const { error } = await supabase.from("push_subscriptions").upsert(
    {
      user_id: user.id,
      endpoint: input.endpoint,
      p256dh: input.p256dh,
      auth: input.auth,
      user_agent: input.userAgent ?? null,
    },
    { onConflict: "endpoint" }
  );
  if (error) throw error;
}

export async function removerInscricaoPush(endpoint: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  if (error) throw error;
}

/* ===================== Contas e Cartões (gestão) ===================== */

export async function excluirConta(accountId: string) {
  const supabase = await createClient();
  // soft delete — mantém o histórico de transações intacto
  const { error } = await supabase.from("accounts").update({ ativo: false }).eq("id", accountId);
  if (error) throw error;
  revalidatePath("/");
}

export async function editarCartao(input: {
  accountId: string;
  limite: number;
  diaFechamento: number;
  diaVencimento: number;
}) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("cards")
    .update({ limite: input.limite, dia_fechamento: input.diaFechamento, dia_vencimento: input.diaVencimento })
    .eq("account_id", input.accountId);
  if (error) throw error;
  revalidatePath("/");
}

/* ===================== Categorias (gestão) ===================== */

export async function criarCategoria(input: { nome: string; cor?: string; icone?: string }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  const { error } = await supabase.from("categories").insert({
    user_id: user.id,
    nome: input.nome,
    cor: input.cor ?? null,
    icone: input.icone ?? "default",
    is_sistema: false,
  });
  if (error) throw error;
  revalidatePath("/");
}

export async function criarSubcategoria(input: { nome: string; parentId: string }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  const { error } = await supabase.from("categories").insert({
    user_id: user.id,
    nome: input.nome,
    parent_id: input.parentId,
    is_sistema: false,
  });
  if (error) throw error;
  revalidatePath("/");
}

/** Só permite excluir categorias criadas pelo usuário — as de fábrica (is_sistema) ficam protegidas. */
export async function excluirCategoria(categoryId: string) {
  const supabase = await createClient();
  const { data: cat } = await supabase.from("categories").select("is_sistema").eq("id", categoryId).single();
  if (cat?.is_sistema) throw new Error("Essa categoria vem de fábrica e não pode ser excluída.");

  const { error } = await supabase.from("categories").delete().eq("id", categoryId);
  if (error) throw error;
  revalidatePath("/");
}

/* ===================== Comprovantes ===================== */

export async function criarComprovante(input: {
  storagePath: string;
  transactionId: string | null;
  valor: number | null;
  data: string | null;
  estabelecimento: string | null;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  const { error } = await supabase.from("receipts").insert({
    user_id: user.id,
    storage_path: input.storagePath,
    transaction_id: input.transactionId,
    valor: input.valor,
    data: input.data,
    estabelecimento: input.estabelecimento,
  });
  if (error) throw error;
  revalidatePath("/");
}

export async function excluirComprovante(receiptId: string, storagePath: string) {
  const supabase = await createClient();
  await supabase.storage.from("comprovantes").remove([storagePath]);
  const { error } = await supabase.from("receipts").delete().eq("id", receiptId);
  if (error) throw error;
  revalidatePath("/");
}

/* ===================== Home Care — Usuários / Perfis ===================== */

export async function editarPerfil(input: { id: string; nome: string; modulos: string[]; cor?: string }) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ nome: input.nome, modulos: input.modulos, ...(input.cor ? { cor: input.cor } : {}) })
    .eq("id", input.id);
  if (error) throw error;
  revalidatePath("/");
  revalidatePath("/usuarios");
}

/* ===================== Home Care — Atividades ===================== */

export async function criarAtividade(input: {
  nome: string;
  recorrencia: "diario" | "semanal" | "personalizado";
  diasSemana: number[] | null; // 0=Dom .. 6=Sáb
  responsavel: string | null;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  const { data: perfil } = await supabase.from("profiles").select("household_id").eq("id", user.id).single();
  if (!perfil) throw new Error("Perfil não encontrado.");

  const { error } = await supabase.from("activities").insert({
    household_id: perfil.household_id,
    nome: input.nome,
    recorrencia: input.recorrencia,
    dias_semana: input.recorrencia === "diario" ? null : input.diasSemana,
    responsavel: input.responsavel,
    criado_por: user.id,
  });
  if (error) throw error;
  revalidatePath("/atividades");
}

export async function excluirAtividade(id: string) {
  const supabase = await createClient();
  // soft delete — preserva o histórico de conclusões já registradas
  const { error } = await supabase.from("activities").update({ ativo: false }).eq("id", id);
  if (error) throw error;
  revalidatePath("/atividades");
}

/** Alterna a conclusão de uma atividade num dia — marca se não existe, desmarca se já existe. */
export async function alternarConclusao(activityId: string, dataISO: string, jaConcluida: boolean) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  if (jaConcluida) {
    const { error } = await supabase
      .from("activity_completions")
      .delete()
      .eq("activity_id", activityId)
      .eq("data", dataISO);
    if (error) throw error;
  } else {
    const { data: perfil } = await supabase.from("profiles").select("household_id").eq("id", user.id).single();
    if (!perfil) throw new Error("Perfil não encontrado.");
    const { error } = await supabase.from("activity_completions").upsert(
      { activity_id: activityId, household_id: perfil.household_id, data: dataISO, feito_por: user.id },
      { onConflict: "activity_id,data" }
    );
    if (error) throw error;
  }
  revalidatePath("/atividades");
}

/* ===================== Home Care — Lista de compras ===================== */

export async function criarItemCompra(input: { nome: string; responsavel: string | null }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");

  const { data: perfil } = await supabase.from("profiles").select("household_id").eq("id", user.id).single();
  if (!perfil) throw new Error("Perfil não encontrado.");

  const { error } = await supabase.from("shopping_items").insert({
    household_id: perfil.household_id,
    nome: input.nome,
    responsavel: input.responsavel,
    criado_por: user.id,
  });
  if (error) throw error;
  revalidatePath("/atividades");
}

export async function alternarComprado(id: string, comprado: boolean) {
  const supabase = await createClient();
  const { error } = await supabase.from("shopping_items").update({ comprado: !comprado }).eq("id", id);
  if (error) throw error;
  revalidatePath("/atividades");
}

export async function excluirItemCompra(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("shopping_items").delete().eq("id", id);
  if (error) throw error;
  revalidatePath("/atividades");
}

/* ----- Buscar faturas do e-mail agora (botão em A Pagar) ----- */

export type ResultadoBusca =
  | { ok: true; emails: number; novas: number; jaExistiam: number; falhas: number }
  | { ok: false; mensagem: string };

/**
 * Pede ao script do Gmail (publicado como app da web) para rodar a busca na hora.
 * Só o dono do Financeiro (CONTAS_USER_ID) pode disparar. O segredo vai pelo servidor,
 * nunca pelo navegador.
 */
export async function buscarFaturasAgora(): Promise<ResultadoBusca> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, mensagem: "Faça login de novo." };
  const dono = process.env.CONTAS_USER_ID?.trim();
  if (!dono || user.id !== dono) return { ok: false, mensagem: "Só o dono das contas pode buscar faturas." };

  const url = process.env.CONTAS_SCRIPT_URL?.trim();
  const segredo = process.env.CONTAS_WEBHOOK_SECRET?.trim();
  if (!url || !segredo) return { ok: false, mensagem: "Falta configurar CONTAS_SCRIPT_URL na Vercel." };
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) {
    return { ok: false, mensagem: "CONTAS_SCRIPT_URL não parece um endereço de app da web do Apps Script." };
  }

  try {
    // O Apps Script responde com um redirecionamento; o fetch segue e lê o resultado.
    const resp = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ segredo }),
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(55_000),
    });
    const json = (await resp.json().catch(() => null)) as
      | { ok?: boolean; erro?: string; resumo?: { emails?: number; novas?: number; jaExistiam?: number; falhas?: number } }
      | null;
    if (!json?.ok) {
      console.error("buscarFaturasAgora: script respondeu", resp.status, json?.erro);
      if (json?.erro === "ocupado") return { ok: false, mensagem: "Uma busca já está rodando. Tente de novo em um minuto." };
      if (json?.erro === "nao_autorizado") return { ok: false, mensagem: "O script recusou o segredo. Confira CONTAS_WEBHOOK_SECRET." };
      return { ok: false, mensagem: "Não foi possível buscar agora. Tente de novo mais tarde." };
    }
    revalidatePath("/");
    const r = json.resumo ?? {};
    return { ok: true, emails: r.emails ?? 0, novas: r.novas ?? 0, jaExistiam: r.jaExistiam ?? 0, falhas: r.falhas ?? 0 };
  } catch (e) {
    console.error("buscarFaturasAgora: falha ao chamar o script", e instanceof Error ? e.message : e);
    return { ok: false, mensagem: "Não foi possível falar com o script agora." };
  }
}
