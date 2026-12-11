/**
 * Leitura de linha digitável / código de barras de boletos brasileiros.
 *
 * Existem dois formatos:
 *  - BANCÁRIO (ficha de compensação): o vencimento é codificado como um
 *    "fator de vencimento" — dias corridos desde 07/10/1997. Por isso,
 *    valor E vencimento sempre podem ser extraídos com certeza.
 *  - CONVÊNIO / ARRECADAÇÃO (concessionárias como a Equatorial): o valor
 *    é sempre confiável, mas o vencimento raramente vem codificado —
 *    ele só existe impresso no boleto. Por isso, quando só temos a foto
 *    do código de barras (sem o texto do PDF), pedimos para o usuário
 *    confirmar a data antes de salvar.
 */

export interface LeituraBoleto {
  tipo: "bancario" | "convenio";
  valor: number | null;
  vencimento: string | null; // YYYY-MM-DD
  linhaDigitavel: string;    // usada como dedup_key
}

const soDigitos = (s: string) => s.replace(/\D/g, "");

/**
 * Converte o fator de vencimento em data YYYY-MM-DD.
 *
 * O fator conta dias a partir de 07/10/1997 e chegou a 9999 em 21/02/2025.
 * Desde 22/02/2025 ele recomeçou em 1000 (regra da Febraban). Os dois ciclos
 * usam os mesmos números, então escolhemos a data mais próxima de hoje.
 */
function fatorParaData(fator: number, hoje = new Date()): string | null {
  if (!fator || fator < 1000) return null;
  const dia = 86400000;
  const cicloAntigo = Date.UTC(1997, 9, 7) + fator * dia;
  const cicloNovo = Date.UTC(2025, 1, 22) + (fator - 1000) * dia;
  const agora = hoje.getTime();
  const escolhida = Math.abs(cicloNovo - agora) <= Math.abs(cicloAntigo - agora) ? cicloNovo : cicloAntigo;
  return new Date(escolhida).toISOString().slice(0, 10);
}

/** Dígito verificador geral do código de barras bancário (módulo 11, posição 5). */
function dvBancarioOk(barras44: string): boolean {
  const semDv = barras44.slice(0, 4) + barras44.slice(5);
  let soma = 0;
  let peso = 2;
  for (let i = semDv.length - 1; i >= 0; i--) {
    soma += Number(semDv[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = 11 - (soma % 11);
  const dv = resto === 0 || resto === 10 || resto === 11 ? 1 : resto;
  return dv === Number(barras44[4]);
}

/** Linha digitável bancária (47) para código de barras (44). */
function linhaBancariaParaBarras(l: string): string {
  return l.slice(0, 4) + l[32] + l.slice(33, 47) + l.slice(4, 9) + l.slice(10, 20) + l.slice(21, 31);
}

/**
 * Aceita tanto a linha digitável (com pontos/espaços) quanto o código de
 * barras puro (44 dígitos), em formato bancário (começa com código do
 * banco, ex. 341, 001, 033...) ou convênio (começa com 8).
 */
export function lerBoleto(entrada: string): LeituraBoleto | null {
  const digitos = soDigitos(entrada);

  // Convênio: sempre 44 dígitos, e o Febraban reserva o 1º dígito '8' para
  // arrecadação/concessionárias. O 3º dígito indica se o valor está no
  // próprio código (6 ou 7) ou em tabela externa (8/9).
  // Convênio digitado: 48 dígitos (4 blocos de 11 + 1 dígito verificador cada)
  if (digitos.length === 48 && digitos[0] === "8") {
    const barras = digitos.slice(0, 11) + digitos.slice(12, 23) + digitos.slice(24, 35) + digitos.slice(36, 47);
    const lido = lerBoleto(barras);
    return lido ? { ...lido, linhaDigitavel: digitos } : null;
  }

  if (digitos.length === 44 && digitos[0] === "8") {
    const indicadorValor = digitos[2];
    let valor: number | null = null;
    if (indicadorValor === "6" || indicadorValor === "7") {
      const valorStr = digitos.slice(4, 15);
      valor = parseInt(valorStr, 10) / 100;
    }
    return { tipo: "convenio", valor, vencimento: null, linhaDigitavel: digitos };
  }

  // Bancário: linha digitável tem 47 dígitos (com DVs); código de barras puro tem 44.
  if (digitos.length === 47) {
    if (!dvBancarioOk(linhaBancariaParaBarras(digitos))) return null;
    // campo 5 (posições 33-47, 0-indexed 32..46): DV geral(1) + fator(4) + valor(10)
    const campoLivreEFator = digitos.slice(32); // 15 dígitos: 1 dv + 4 fator + 10 valor
    const fator = parseInt(campoLivreEFator.slice(1, 5), 10);
    const valorStr = campoLivreEFator.slice(5, 15);
    const valor = parseInt(valorStr, 10) / 100;
    const vencimento = fatorParaData(fator);
    return { tipo: "bancario", valor: isNaN(valor) ? null : valor, vencimento, linhaDigitavel: digitos };
  }

  if (digitos.length === 44) {
    if (!dvBancarioOk(digitos)) return null;
    // código de barras bancário puro: banco(3) moeda(1) dv(1) fator(4) valor(10) campolivre(25)
    const fator = parseInt(digitos.slice(5, 9), 10);
    const valorStr = digitos.slice(9, 19);
    const valor = parseInt(valorStr, 10) / 100;
    const vencimento = fatorParaData(fator);
    return { tipo: "bancario", valor: isNaN(valor) ? null : valor, vencimento, linhaDigitavel: digitos };
  }

  return null;
}

/** Extrai valor, vencimento e mês de referência do TEXTO de uma fatura em PDF (contas de consumo em geral — energia, água). */
export interface LeituraPdfFatura {
  valor: number | null;
  vencimento: string | null; // YYYY-MM-DD
  referencia: string | null; // "Agosto/2026" como veio no texto
  linhaDigitavel: string | null;
}

export function lerTextoFaturaConsumo(texto: string): LeituraPdfFatura {
  const norm = texto.replace(/\u00a0/g, " ");

  // Valor: procura "Total a pagar" / "Valor a pagar" / "Valor do documento" seguido de R$
  const valorMatch =
    norm.match(/(?:total a pagar|valor a pagar|valor do documento)[^\d]{0,20}([\d.]+,\d{2})/i) ||
    norm.match(/R\$\s*([\d.]+,\d{2})/i);
  const valor = valorMatch ? parseFloat(valorMatch[1].replace(/\./g, "").replace(",", ".")) : null;

  // Vencimento: dd/mm/aaaa perto da palavra "vencimento"
  const vencMatch = norm.match(/vencimento[^\d]{0,15}(\d{2}\/\d{2}\/\d{4})/i);
  let vencimento: string | null = null;
  if (vencMatch) {
    const [d, m, y] = vencMatch[1].split("/");
    vencimento = `${y}-${m}-${d}`;
  }

  // Referência: "Mês/Ano de referência" tipo "AGOSTO/2026"
  const refMatch = norm.match(
    /refer[êe]ncia[^\wçÇ]{0,15}([A-ZÇa-zç]+\/\d{4})/i
  );
  const referencia = refMatch ? refMatch[1] : null;

  const linhaDigitavel = encontrarLinhaDigitavel(norm);

  return { valor, vencimento, referencia, linhaDigitavel };
}

/**
 * Procura uma linha digitável no texto (de PDF ou de e-mail), pelo desenho
 * dos blocos, e só devolve uma que o leitor de boleto aceite.
 *  - bancária: 5.5 5.6 5.6 1 14   (47 dígitos)
 *  - convênio: 11-1 11-1 11-1 11-1 (48 dígitos)
 */
export function encontrarLinhaDigitavel(texto: string): string | null {
  const padroes = [
    /\d{5}[.\s]?\d{5}\s+\d{5}[.\s]?\d{6}\s+\d{5}[.\s]?\d{6}\s+\d\s+\d{14}/g,
    /8\d{10}[\s-]?\d\s+\d{11}[\s-]?\d\s+\d{11}[\s-]?\d\s+\d{11}[\s-]?\d/g,
  ];
  for (const re of padroes) {
    for (const m of texto.matchAll(re)) {
      const digitos = soDigitos(m[0]);
      if (lerBoleto(digitos)) return digitos;
    }
  }
  return null;
}

/**
 * Converte a linha digitável (47 bancária ou 48 convênio) no número de 44
 * dígitos que vai desenhado nas barras. Aceita também os 44 dígitos puros.
 */
export function linhaParaBarras(entrada: string): string | null {
  const d = soDigitos(entrada);
  if (d.length === 44) return d;
  if (d.length === 48 && d[0] === "8") return d.slice(0, 11) + d.slice(12, 23) + d.slice(24, 35) + d.slice(36, 47);
  if (d.length === 47) return linhaBancariaParaBarras(d);
  return null;
}
