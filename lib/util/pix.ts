/**
 * Leitura do Pix "copia e cola" (BR Code, padrão EMV do Banco Central).
 *
 * O código é uma sequência de campos ID(2) + TAMANHO(2) + VALOR. Os que nos
 * interessam:
 *   54 — valor (opcional; "440.69")
 *   59 — nome de quem recebe ("EQUATORIAL GOIAS")
 *   60 — cidade de quem recebe
 *   62 — dados adicionais; dentro dele, 05 = identificador (txid)
 *   63 — CRC16 de todo o código até "6304" (confere se nada foi alterado)
 *
 * O CRC é o que nos protege de um código colado pela metade ou adulterado:
 * se não bater, o app avisa e não salva.
 */

export interface LeituraPix {
  codigo: string;              // o copia e cola exatamente como deve ser colado no banco
  valor: number | null;
  beneficiario: string | null;
  cidade: string | null;
  txid: string | null;
  crcValido: boolean;
}

/** CRC16-CCITT (polinômio 0x1021, valor inicial 0xFFFF), como pede o manual do BR Code. */
export function crc16(texto: string): string {
  let crc = 0xffff;
  for (let i = 0; i < texto.length; i++) {
    crc ^= texto.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

type Campo = { id: string; valor: string };

/** Lê os campos TLV a partir do início de `s`. Para no campo 63 (CRC). */
function lerCampos(s: string): { campos: Campo[]; fim: number } | null {
  const campos: Campo[] = [];
  let i = 0;
  while (i + 4 <= s.length) {
    const id = s.slice(i, i + 2);
    const tam = Number(s.slice(i + 2, i + 4));
    if (!/^\d{2}$/.test(id) || !Number.isInteger(tam)) return null;
    const valor = s.slice(i + 4, i + 4 + tam);
    if (valor.length !== tam) return null;
    campos.push({ id, valor });
    i += 4 + tam;
    if (id === "63") return { campos, fim: i };
  }
  return null;
}

/** Lê um código Pix copia e cola. Devolve null se não for um BR Code. */
export function lerPix(entrada: string): LeituraPix | null {
  // quebras de linha aparecem quando o código vem de PDF ou de e-mail
  const s = entrada.replace(/[\r\n]+/g, "").trim();
  const ini = s.indexOf("000201");
  if (ini < 0) return null;
  const lido = lerCampos(s.slice(ini));
  if (!lido) return null;

  const codigo = s.slice(ini, ini + lido.fim);
  const campo = (id: string) => lido.campos.find((c) => c.id === id)?.valor ?? null;
  const crcInformado = campo("63");
  const crcValido = !!crcInformado && crc16(codigo.slice(0, -4)) === crcInformado.toUpperCase();

  let txid: string | null = null;
  const adicionais = campo("62");
  if (adicionais) {
    const sub = lerSubcampos(adicionais);
    txid = sub.find((c) => c.id === "05")?.valor ?? null;
  }

  const valorStr = campo("54");
  const valor = valorStr && !isNaN(Number(valorStr)) ? Number(valorStr) : null;

  return {
    codigo,
    valor,
    beneficiario: campo("59")?.trim() || null,
    cidade: campo("60")?.trim() || null,
    txid: txid && txid !== "***" ? txid : null,
    crcValido,
  };
}

function lerSubcampos(s: string): Campo[] {
  const out: Campo[] = [];
  let i = 0;
  while (i + 4 <= s.length) {
    const id = s.slice(i, i + 2);
    const tam = Number(s.slice(i + 2, i + 4));
    if (!Number.isInteger(tam)) break;
    out.push({ id, valor: s.slice(i + 4, i + 4 + tam) });
    i += 4 + tam;
  }
  return out;
}

/** Procura um Pix copia e cola válido dentro de um texto maior (corpo de e-mail, texto de PDF). */
export function encontrarPix(texto: string): LeituraPix | null {
  const limpo = texto.replace(/[\r\n]+/g, "");
  let pos = limpo.indexOf("000201");
  let primeiro: LeituraPix | null = null;
  while (pos >= 0) {
    const lido = lerPix(limpo.slice(pos));
    if (lido?.crcValido) return lido;
    if (lido && !primeiro) primeiro = lido;
    pos = limpo.indexOf("000201", pos + 6);
  }
  return primeiro;
}
