/**
 * Desenha o código de barras do boleto (Intercalado 2 de 5, padrão Febraban)
 * em SVG, para ler com a câmera de outro celular.
 */
const PADROES = ["nnwwn", "wnnnw", "nwnnw", "wwnnn", "nnwnw", "wnwnn", "nwwnn", "nnnww", "wnnwn", "nwnwn"];
const LARGO = 3;

function barrasITF(digitos: string): { x: number; w: number }[] {
  const barras: { x: number; w: number }[] = [];
  let x = 10; // zona clara à esquerda
  const add = (largura: number, preta: boolean) => {
    if (preta) barras.push({ x, w: largura });
    x += largura;
  };
  // início: barra fina, espaço fino, barra fina, espaço fino
  add(1, true); add(1, false); add(1, true); add(1, false);
  for (let i = 0; i < digitos.length; i += 2) {
    const b = PADROES[Number(digitos[i])];
    const e = PADROES[Number(digitos[i + 1])];
    for (let j = 0; j < 5; j++) {
      add(b[j] === "w" ? LARGO : 1, true);
      add(e[j] === "w" ? LARGO : 1, false);
    }
  }
  // fim: barra larga, espaço fino, barra fina
  add(LARGO, true); add(1, false); add(1, true);
  barras.push({ x: x + 10, w: 0 }); // marca a largura total com zona clara
  return barras;
}

export function CodigoDeBarras({ codigo44 }: { codigo44: string }) {
  if (!/^\d{44}$/.test(codigo44)) return null;
  const barras = barrasITF(codigo44);
  const total = barras[barras.length - 1].x;
  return (
    <svg
      viewBox={`0 0 ${total} 50`}
      preserveAspectRatio="none"
      role="img"
      aria-label="Código de barras do boleto"
      className="block w-full h-[72px] bg-white"
    >
      {barras.slice(0, -1).map((b, i) => (
        <rect key={i} x={b.x} y={0} width={b.w} height={50} fill="#000" />
      ))}
    </svg>
  );
}
