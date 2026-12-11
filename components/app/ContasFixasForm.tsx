"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";
import { desativarContaFixa, salvarContaFixa } from "@/lib/data/actions";
import { fmtBRL } from "@/lib/util/format";
import type { CategoryTree, FormaPagamento, RecurringBill } from "@/lib/types/database";
import { BOTAO_PRINCIPAL, Campo, Erro, INPUT, lerValor, valorParaCampo } from "./formulario";

const FORMAS: { id: FormaPagamento; label: string }[] = [
  { id: "pix", label: "Pix" },
  { id: "boleto", label: "Boleto" },
  { id: "debito_automatico", label: "Débito automático" },
  { id: "outro", label: "Outro" },
];

/** Contas que se repetem todo mês. Cada uma ganha um lugar "aguardando fatura" no mês. */
export function ContasFixasForm({
  contasFixas,
  categoryTree,
  onSalvo,
}: {
  contasFixas: RecurringBill[];
  categoryTree: CategoryTree[];
  onSalvo: () => void;
}) {
  const [editando, setEditando] = useState<RecurringBill | "nova" | null>(null);
  const ativas = contasFixas.filter((f) => f.ativo).sort((a, b) => a.dia_vencimento - b.dia_vencimento);

  if (editando) {
    return (
      <EditarFixa
        fixa={editando === "nova" ? null : editando}
        categoryTree={categoryTree}
        onVoltar={() => setEditando(null)}
        onSalvo={() => {
          setEditando(null);
          onSalvo();
        }}
      />
    );
  }

  return (
    <div>
      <h3 className="text-[18px] font-extrabold mt-0.5 mb-1">Contas fixas</h3>
      <p className="text-[12.5px] text-[var(--muted)] mb-4">
        Todo mês elas aparecem em A Pagar como aguardando fatura. Quando a fatura chega por e-mail ou você cola o código, ela é preenchida.
      </p>

      <div className="flex flex-col mb-3">
        {ativas.length === 0 && (
          <div className="text-[13px] text-[var(--muted)] text-center py-6">Nenhuma conta fixa ainda.</div>
        )}
        {ativas.map((f) => (
          <button
            key={f.id}
            onClick={() => setEditando(f)}
            className="flex items-center gap-3 py-3 border-b border-[var(--line)] last:border-0 text-left"
          >
            <span className="w-[34px] h-[34px] rounded-[11px] grid place-items-center bg-[var(--surface-2)] text-[var(--brand)] text-[13px] font-extrabold num">
              {f.dia_vencimento}
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[14.5px] font-semibold truncate">{f.nome}</div>
              <div className="text-[12px] text-[var(--muted)] truncate">
                dia {f.dia_vencimento}
                {f.valor_estimado ? ` · cerca de ${fmtBRL(Number(f.valor_estimado))}` : ""}
                {f.remetente_email ? " · chega por e-mail" : " · entrada manual"}
              </div>
            </div>
            <Icon name="chev" className="w-4 h-4 text-[var(--muted)]" />
          </button>
        ))}
      </div>

      <button onClick={() => setEditando("nova")} className={`${BOTAO_PRINCIPAL} flex items-center justify-center gap-2`}>
        <Icon name="plus" className="w-[18px] h-[18px]" /> Nova conta fixa
      </button>
    </div>
  );
}

function EditarFixa({
  fixa,
  categoryTree,
  onVoltar,
  onSalvo,
}: {
  fixa: RecurringBill | null;
  categoryTree: CategoryTree[];
  onVoltar: () => void;
  onSalvo: () => void;
}) {
  const [nome, setNome] = useState(fixa?.nome ?? "");
  const [dia, setDia] = useState(String(fixa?.dia_vencimento ?? ""));
  const [valor, setValor] = useState(valorParaCampo(fixa?.valor_estimado ?? null));
  const [forma, setForma] = useState<FormaPagamento>(fixa?.forma ?? "pix");
  const [categoryId, setCategoryId] = useState(fixa?.category_id ?? "");
  const [email, setEmail] = useState(fixa?.remetente_email ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    const v = valor.trim() ? lerValor(valor) : null;
    if (v !== null && !(v >= 0)) return setErro("Valor estimado inválido.");
    setSalvando(true);
    try {
      await salvarContaFixa({
        id: fixa?.id ?? null,
        nome,
        diaVencimento: Number(dia),
        valorEstimado: v,
        forma,
        categoryId: categoryId || null,
        remetenteEmail: email || null,
      });
      onSalvo();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }

  async function desativar() {
    if (!fixa) return;
    if (!window.confirm(`Parar de acompanhar ${fixa.nome}? As faturas já pagas continuam no histórico.`)) return;
    setSalvando(true);
    try {
      await desativarContaFixa(fixa.id);
      onSalvo();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não foi possível remover.");
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar}>
      <button type="button" onClick={onVoltar} className="flex items-center gap-1 text-[13px] font-bold text-[var(--brand)] mb-2">
        <Icon name="chev" className="w-4 h-4 rotate-180" /> Contas fixas
      </button>
      <h3 className="text-[18px] font-extrabold mb-4">{fixa ? fixa.nome : "Nova conta fixa"}</h3>

      <Campo label="Nome">
        <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Energia" className={INPUT} />
      </Campo>
      <div className="grid grid-cols-2 gap-3">
        <Campo label="Dia do vencimento">
          <input inputMode="numeric" value={dia} onChange={(e) => setDia(e.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="10" className={`${INPUT} num`} />
        </Campo>
        <Campo label="Valor médio (R$)">
          <input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="opcional" className={`${INPUT} num`} />
        </Campo>
      </div>

      <Campo label="Como costuma pagar">
        <div className="flex flex-wrap gap-2">
          {FORMAS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setForma(f.id)}
              className={`px-3 py-2 rounded-xl text-[13px] font-bold border ${
                forma === f.id ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]" : "border-[var(--line)] text-[var(--muted)]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </Campo>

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

      <Campo
        label="E-mail de quem manda a fatura"
        dica="Só faturas desse remetente entram sozinhas. Deixe vazio se ela ainda não chega por e-mail."
      >
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="ex.: faturas@empresa.com.br"
          className={INPUT}
        />
      </Campo>

      <Erro texto={erro} />
      <button type="submit" disabled={salvando} className={BOTAO_PRINCIPAL}>
        {salvando ? "Salvando..." : "Salvar"}
      </button>
      {fixa && (
        <button type="button" onClick={desativar} disabled={salvando} className="w-full text-[13px] font-bold text-[var(--out)] py-3">
          Parar de acompanhar esta conta
        </button>
      )}
    </form>
  );
}
