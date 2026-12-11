"use client";

import { useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { salvarConta } from "@/lib/data/actions";
import { lerCodigoPagamento, type CodigoPagamento } from "@/lib/util/codigo-pagamento";
import { fmtBRL, fmtDataCurta } from "@/lib/util/format";
import type { CategoryTree, Commitment, RecurringBill } from "@/lib/types/database";
import { BOTAO_PRINCIPAL, Campo, Erro, INPUT, lerValor, valorParaCampo } from "./formulario";

/**
 * Adiciona uma conta do mês colando o Pix copia e cola ou o código de barras
 * (ou lendo um PDF). Quando vem de uma conta fixa "aguardando fatura", completa ela.
 */
export function AdicionarContaForm({
  categoryTree,
  contasFixas,
  lugar,
  onSalvo,
}: {
  categoryTree: CategoryTree[];
  contasFixas: RecurringBill[];
  lugar: Commitment | null; // conta fixa aguardando fatura
  onSalvo: () => void;
}) {
  const fixaInicial = lugar?.recurring_bill_id ?? "";
  const [fixaId, setFixaId] = useState<string>(fixaInicial);
  const [nome, setNome] = useState(lugar?.nome ?? "");
  const [codigo, setCodigo] = useState("");
  const [lido, setLido] = useState<CodigoPagamento | null>(null);
  const [valor, setValor] = useState(valorParaCampo(lugar ? Number(lugar.valor) : null));
  const [vencimento, setVencimento] = useState(lugar?.data_vencimento ?? "");
  const [categoryId, setCategoryId] = useState<string>(lugar?.category_id ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [lendoPdf, setLendoPdf] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);

  function escolherFixa(id: string) {
    setFixaId(id);
    const f = contasFixas.find((x) => x.id === id);
    if (f) {
      setNome(f.nome);
      if (f.category_id) setCategoryId(f.category_id);
    }
  }

  function aplicarLeitura(texto: string) {
    const r = lerCodigoPagamento(texto);
    setLido(r);
    if (!r.pix && !r.linha) {
      setErro("Não achei Pix nem código de barras nesse texto.");
      return;
    }
    if (r.pix && !r.pixValido) {
      setErro("O código Pix parece incompleto. Copie de novo da fatura.");
      return;
    }
    setErro(null);
    if (r.valor) setValor(valorParaCampo(r.valor));
    if (r.vencimento) setVencimento(r.vencimento);
    if (!nome && r.beneficiario) setNome(r.beneficiario);
  }

  async function lerPdf(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLendoPdf(true);
    setErro(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/extrair-pdf", { method: "POST", body: form });
      if (!res.ok) throw new Error("Não consegui ler esse PDF.");
      const { text } = await res.json();
      aplicarLeitura(text);
      const r = lerCodigoPagamento(text);
      if (r.pix) setCodigo(r.pix);
      else if (r.linha) setCodigo(r.linha);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não consegui ler esse PDF.");
    } finally {
      setLendoPdf(false);
      if (arquivo.current) arquivo.current.value = "";
    }
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    const v = lerValor(valor);
    if (!nome.trim()) return setErro("Dê um nome para a conta.");
    if (!(v > 0)) return setErro("Informe o valor da conta.");
    if (!vencimento) return setErro("Informe o vencimento.");
    setSalvando(true);
    try {
      await salvarConta({
        nome,
        valor: v,
        dataVencimento: vencimento,
        codigo: codigo || null,
        categoryId: categoryId || null,
        recurringBillId: fixaId || null,
        referencia: lido?.referencia ?? null,
        origem: "manual",
      });
      onSalvo();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }

  const fixasAtivas = contasFixas.filter((f) => f.ativo);

  return (
    <form onSubmit={salvar}>
      <h3 className="text-[18px] font-extrabold mt-0.5 mb-1">{lugar ? `Fatura de ${lugar.nome}` : "Adicionar conta"}</h3>
      <p className="text-[12.5px] text-[var(--muted)] mb-4">
        Cole o Pix copia e cola ou o código de barras. Eu preencho valor e vencimento quando o código traz.
      </p>

      <Campo label="Pix copia e cola ou código de barras">
        <textarea
          value={codigo}
          onChange={(e) => setCodigo(e.target.value)}
          onBlur={() => codigo.trim() && aplicarLeitura(codigo)}
          onPaste={(e) => {
            const t = e.clipboardData.getData("text");
            setTimeout(() => aplicarLeitura(t), 0);
          }}
          rows={3}
          placeholder="00020126... ou 75691.11110 ..."
          className={`${INPUT} text-[13px] num resize-none`}
        />
      </Campo>

      <button
        type="button"
        onClick={() => arquivo.current?.click()}
        disabled={lendoPdf}
        className="w-full flex items-center justify-center gap-2 border border-dashed border-[var(--line)] rounded-xl py-3 text-[13px] font-bold text-[var(--brand)] mb-4 disabled:opacity-60"
      >
        <Icon name="comprovante" className="w-[18px] h-[18px]" />
        {lendoPdf ? "Lendo o PDF..." : "Ou ler do PDF da fatura"}
      </button>
      <input ref={arquivo} type="file" accept="application/pdf" className="hidden" onChange={lerPdf} />

      {lido && (lido.pix || lido.linha) && (
        <div className="bg-[var(--surface-2)] rounded-xl px-3.5 py-3 mb-4 text-[12.5px] flex flex-col gap-1">
          <div className="flex items-center gap-1.5 font-bold text-[var(--ink)]">
            <Icon name={lido.pix ? "qr" : "codigo"} className="w-[15px] h-[15px] text-[var(--brand)]" />
            {lido.pix ? (lido.pixValido ? "Pix conferido" : "Pix com problema") : "Código de barras conferido"}
          </div>
          {lido.beneficiario && <div className="text-[var(--muted)]">Recebedor: <b className="text-[var(--ink)]">{lido.beneficiario}</b></div>}
          {lido.valor ? <div className="text-[var(--muted)]">Valor no código: <b className="text-[var(--ink)] num">{fmtBRL(lido.valor)}</b></div> : null}
          {lido.vencimento ? <div className="text-[var(--muted)]">Vencimento: <b className="text-[var(--ink)]">{fmtDataCurta(lido.vencimento)}</b></div> : null}
        </div>
      )}

      {!lugar && fixasAtivas.length > 0 && (
        <Campo label="É de uma conta fixa?">
          <select value={fixaId} onChange={(e) => escolherFixa(e.target.value)} className={INPUT}>
            <option value="">Não, é avulsa</option>
            {fixasAtivas.map((f) => (
              <option key={f.id} value={f.id}>{f.nome}</option>
            ))}
          </select>
        </Campo>
      )}

      <Campo label="Nome">
        <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Energia, Internet" className={INPUT} />
      </Campo>

      <div className="grid grid-cols-2 gap-3">
        <Campo label="Valor (R$)">
          <input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" className={`${INPUT} num`} />
        </Campo>
        <Campo label="Vencimento">
          <input type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} className={INPUT} />
        </Campo>
      </div>

      <Campo label="Categoria">
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={INPUT}>
          <option value="">Sem categoria</option>
          {categoryTree.map((root) => (
            <optgroup key={root.id} label={root.nome}>
              <option value={root.id}>{root.nome}</option>
              {root.subs.map((s) => (
                <option key={s.id} value={s.id}>{root.nome} › {s.nome}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </Campo>

      <Erro texto={erro} />
      <button type="submit" disabled={salvando} className={BOTAO_PRINCIPAL}>
        {salvando ? "Salvando..." : "Salvar conta"}
      </button>
    </form>
  );
}
