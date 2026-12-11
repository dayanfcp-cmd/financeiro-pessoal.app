// Lê de um texto qualquer (colado, corpo de e-mail ou texto de PDF) o que dá para pagar:
// Pix copia e cola e/ou linha digitável, mais valor, vencimento e recebedor.
// Funciona no navegador e no servidor (sem dependências).

import { encontrarPix } from "@/lib/util/pix";
import { lerBoleto, encontrarLinhaDigitavel } from "@/lib/util/boleto";

export type CodigoPagamento = {
  pix: string | null;
  pixValido: boolean;
  linha: string | null;
  valor: number | null;
  vencimento: string | null; // YYYY-MM-DD
  beneficiario: string | null;
  referencia: string | null; // MM/AAAA
};

function brl(s: string): number | null {
  const n = Number(s.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function dataBr(s: string): string | null {
  const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  const [, d, mo, a] = m;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;
  return `${a}-${mo}-${d}`;
}

export function lerCodigoPagamento(texto: string): CodigoPagamento {
  const t = texto ?? "";
  const pix = encontrarPix(t);

  // linha digitável: primeiro um bloco só de dígitos colado inteiro, depois os padrões com pontos e espaços
  let linha: string | null = null;
  const soDigitos = t.replace(/[\s.\-]/g, "");
  if (/^\d{44,48}$/.test(soDigitos) && lerBoleto(soDigitos)) linha = soDigitos;
  if (!linha) linha = encontrarLinhaDigitavel(t);
  const boleto = linha ? lerBoleto(linha) : null;

  // vencimento e valor escritos no texto (o Pix estático não traz vencimento)
  const plano = t.replace(/\|/g, " ").replace(/\s+/g, " ");
  const mVenc = plano.match(/venc(?:imento|e em|\.)?[^0-9]{0,40}(\d{2}\/\d{2}\/\d{4})/i);
  const mValor =
    plano.match(/(?:valor(?: a pagar| total| do documento)?|total a pagar)[^0-9R]{0,30}R\$\s?([\d.]+,\d{2})/i) ??
    plano.match(/R\$\s?([\d.]+,\d{2})/) ??
    plano.match(/valor\s*:?\s*([\d.]+,\d{2})/i);
  const mRef = plano.match(/refer[eê]ncia[^0-9]{0,15}(\d{2}\/\d{4})/i);

  const valor = pix?.valor ?? boleto?.valor ?? (mValor ? brl(mValor[1]) : null);
  const vencimento = boleto?.vencimento ?? (mVenc ? dataBr(mVenc[1]) : null);

  return {
    pix: pix?.codigo ?? null,
    pixValido: Boolean(pix?.crcValido),
    linha,
    valor: valor ?? null,
    vencimento,
    beneficiario: pix?.beneficiario ?? null,
    referencia: mRef ? mRef[1] : null,
  };
}
