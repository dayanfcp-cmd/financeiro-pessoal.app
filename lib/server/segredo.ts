import { timingSafeEqual } from "crypto";

/** Compara o segredo recebido com o esperado sem vazar tempo de comparação. */
export function segredoConfere(recebido: string | null | undefined, esperado: string | undefined): boolean {
  if (!recebido || !esperado || esperado.length < 24) return false;
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}
