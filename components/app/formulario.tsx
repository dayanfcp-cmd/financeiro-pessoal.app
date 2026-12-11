"use client";

// Peças pequenas de formulário usadas pelas telas da central de contas.

export const INPUT =
  "w-full border border-[var(--line)] rounded-xl px-3.5 py-3 text-[15px] outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15 bg-white";

export const BOTAO_PRINCIPAL =
  "w-full bg-[var(--brand)] text-white font-extrabold py-[15px] rounded-2xl mt-2 mb-1 text-[16px] disabled:opacity-60";

export function Campo({ label, dica, children }: { label: string; dica?: string; children: React.ReactNode }) {
  return (
    <label className="block mb-3.5">
      <span className="block text-[12.5px] font-bold text-[var(--muted)] mb-1.5">{label}</span>
      {children}
      {dica && <span className="block text-[11.5px] text-[var(--muted)] mt-1">{dica}</span>}
    </label>
  );
}

export function Erro({ texto }: { texto: string | null }) {
  if (!texto) return null;
  return <div className="text-[13px] text-[var(--out)] bg-[#fdecec] rounded-xl px-3 py-2.5 mb-3">{texto}</div>;
}

/** "1.234,56" ou "1234.56" → número. */
export function lerValor(s: string): number {
  const limpo = s.trim().replace(/[R$\s]/g, "");
  if (!limpo) return NaN;
  if (limpo.includes(",")) return Number(limpo.replace(/\./g, "").replace(",", "."));
  return Number(limpo);
}

export function valorParaCampo(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n === 0) return "";
  return n.toFixed(2).replace(".", ",");
}
