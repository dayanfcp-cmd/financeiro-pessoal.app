"use client";

import { useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { registrarPagamento } from "@/lib/data/actions";
import { createClient } from "@/lib/supabase/client";
import { fmtBRL, fmtDataCurta } from "@/lib/util/format";
import type { Account, Commitment } from "@/lib/types/database";
import { BOTAO_PRINCIPAL, Campo, Erro, INPUT, lerValor, valorParaCampo } from "./formulario";

/** "Já paguei": o usuário pagou fora do app; aqui só registramos de onde saiu e o comprovante. */
export function RegistrarPagamentoForm({
  conta,
  contas,
  onSalvo,
}: {
  conta: Commitment;
  contas: Account[];
  onSalvo: () => void;
}) {
  const origens = contas.filter((a) => a.tipo !== "cartao" && a.ativo !== false);
  const hoje = new Date();
  const hojeISO = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;

  const [accountId, setAccountId] = useState(origens[0]?.id ?? "");
  const [data, setData] = useState(hojeISO);
  const [valor, setValor] = useState(valorParaCampo(Number(conta.valor)));
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    if (!accountId) return setErro("Escolha de qual conta saiu o dinheiro.");
    const v = lerValor(valor);
    if (!(v > 0)) return setErro("Informe o valor pago.");
    setSalvando(true);
    try {
      let receiptPath: string | null = null;
      if (arquivo) {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) throw new Error("Não autenticado.");
        const ext = arquivo.name.split(".").pop() || "jpg";
        receiptPath = `${user.id}/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage.from("comprovantes").upload(receiptPath, arquivo, { contentType: arquivo.type });
        if (error) throw error;
      }
      await registrarPagamento({ commitmentId: conta.id, accountId, data, valorPago: v, receiptPath });
      onSalvo();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não foi possível registrar.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar}>
      <h3 className="text-[18px] font-extrabold mt-0.5 mb-1">Já paguei {conta.nome}</h3>
      <p className="text-[12.5px] text-[var(--muted)] mb-4">
        Vence {fmtDataCurta(conta.data_vencimento)} · <span className="num">{fmtBRL(Number(conta.valor))}</span>. Isso só registra o
        pagamento que você fez no banco; o app não paga nada.
      </p>

      {origens.length === 0 ? (
        <Erro texto="Cadastre uma conta bancária em Mais, Contas e cartões, para registrar o pagamento." />
      ) : (
        <Campo label="Saiu de qual conta?">
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className={INPUT}>
            {origens.map((a) => (
              <option key={a.id} value={a.id}>{a.nome}</option>
            ))}
          </select>
        </Campo>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Campo label="Valor pago (R$)" dica="Ajuste se teve juros ou multa">
          <input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} className={`${INPUT} num`} />
        </Campo>
        <Campo label="Data do pagamento">
          <input type="date" value={data} onChange={(e) => setData(e.target.value)} className={INPUT} />
        </Campo>
      </div>

      <button
        type="button"
        onClick={() => input.current?.click()}
        className="w-full flex items-center justify-center gap-2 border border-dashed border-[var(--line)] rounded-xl py-3 text-[13px] font-bold text-[var(--brand)] mb-4"
      >
        <Icon name={arquivo ? "check" : "comprovante"} className="w-[18px] h-[18px]" />
        {arquivo ? `Comprovante: ${arquivo.name}` : "Anexar comprovante (opcional)"}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
      />

      <Erro texto={erro} />
      <button type="submit" disabled={salvando || origens.length === 0} className={BOTAO_PRINCIPAL}>
        {salvando ? "Registrando..." : "Confirmar pagamento"}
      </button>
    </form>
  );
}
