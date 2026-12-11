"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { buscarFaturasAgora } from "@/lib/data/actions";
import QRCode from "qrcode";
import { Icon, PersonArt } from "@/components/icons";
import { fmtBRL, fmtDataCurta, visualDaCategoria } from "@/lib/util/format";
import type { Commitment } from "@/lib/types/database";

const CARD =
  "bg-white rounded-[20px] shadow-[0_2px_4px_rgba(76,60,150,0.05),0_14px_34px_rgba(76,60,150,0.09)]";

type CategoriaInfo = { nome: string; parentNome: string | null };

/** Linha digitável em blocos para leitura (47 ou 48 dígitos). */
function formatarLinha(d: string): string {
  if (d.length === 47)
    return `${d.slice(0, 5)}.${d.slice(5, 10)} ${d.slice(10, 15)}.${d.slice(15, 21)} ${d.slice(21, 26)}.${d.slice(26, 32)} ${d[32]} ${d.slice(33)}`;
  if (d.length === 48) return d.match(/.{1,12}/g)!.join(" ");
  return d.replace(/(.{4})/g, "$1 ").trim();
}

function diasAte(data: string, hoje: Date) {
  const alvo = new Date(data + "T12:00:00").getTime();
  const base = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate(), 12).getTime();
  return Math.round((alvo - base) / 86400000);
}

export function ContasDoMes({
  commitments,
  month,
  year,
  categoriaById,
  onJaPaguei,
  onAdicionar,
  onPreencherFixa,
  onContasFixas,
  onAvisos,
}: {
  commitments: Commitment[];
  month: number; // 0-11
  year: number;
  categoriaById: Map<string, CategoriaInfo>;
  onJaPaguei: (k: Commitment) => void;
  onAdicionar: () => void;
  onPreencherFixa: (k: Commitment) => void;
  onContasFixas: () => void;
  onAvisos: () => void;
}) {
  const hoje = new Date();
  const router = useRouter();
  const [buscando, iniciarBusca] = useTransition();
  const [avisoBusca, setAvisoBusca] = useState<{ texto: string; erro: boolean } | null>(null);

  function buscarFaturas() {
    setAvisoBusca(null);
    iniciarBusca(async () => {
      const r = await buscarFaturasAgora();
      if (!r.ok) {
        setAvisoBusca({ texto: r.mensagem, erro: true });
        return;
      }
      const texto =
        r.novas > 0
          ? `${r.novas === 1 ? "1 fatura nova entrou" : `${r.novas} faturas novas entraram`}.`
          : r.emails > 0
            ? "Nenhuma fatura nova: as do e-mail já estavam aqui."
            : "Nenhuma fatura nova no e-mail.";
      setAvisoBusca({ texto: r.falhas > 0 ? `${texto} ${r.falhas} não deu para ler; cole à mão.` : texto, erro: false });
      router.refresh();
    });
  }
  const prefixo = `${year}-${String(month + 1).padStart(2, "0")}`;
  const inicioMes = `${prefixo}-01`;

  const ativas = commitments.filter((k) => k.status !== "cancelado");
  const doMes = ativas.filter((k) => k.data_vencimento.startsWith(prefixo));
  // vencidas de meses anteriores continuam aparecendo até serem pagas
  const atrasadasAntes = ativas.filter((k) => k.status !== "pago" && k.data_vencimento < inicioMes);

  const pendentes = [...atrasadasAntes, ...doMes.filter((k) => k.status !== "pago")].sort((a, b) =>
    a.data_vencimento.localeCompare(b.data_vencimento)
  );
  const pagas = doMes.filter((k) => k.status === "pago");

  const vencidas = pendentes.filter((k) => !k.aguardando_fatura && diasAte(k.data_vencimento, hoje) < 0);
  const prontas = pendentes.filter((k) => !k.aguardando_fatura && diasAte(k.data_vencimento, hoje) >= 0);
  const aguardando = pendentes.filter((k) => k.aguardando_fatura);

  const aPagar = pendentes.reduce((a, k) => a + Number(k.valor), 0);
  const vencido = vencidas.reduce((a, k) => a + Number(k.valor), 0);
  const pago = pagas.reduce((a, k) => a + Number(k.valor), 0);

  const visual = (k: Commitment) => {
    const cat = categoriaById.get(k.category_id ?? "");
    return visualDaCategoria(cat?.parentNome ?? cat?.nome);
  };

  return (
    <div className="pt-2">
      <div className="grid grid-cols-3 gap-2.5 mb-1.5">
        <Resumo titulo="A pagar" valor={aPagar} cor="var(--warn)" />
        <Resumo titulo="Vencido" valor={vencido} cor="var(--out)" />
        <Resumo titulo="Pago" valor={pago} cor="var(--in)" />
      </div>

      <div className="flex gap-2 mt-3">
        <button
          onClick={onAdicionar}
          className="flex-1 flex items-center justify-center gap-2 bg-[var(--brand)] text-white text-[13.5px] font-bold py-3 rounded-[14px]"
        >
          <Icon name="plus" className="w-[18px] h-[18px]" /> Adicionar conta
        </button>
        <button
          onClick={onContasFixas}
          className="flex items-center justify-center gap-2 border border-[var(--line)] bg-white text-[var(--ink)] text-[13px] font-bold px-3.5 py-3 rounded-[14px]"
        >
          <Icon name="calendario" className="w-[18px] h-[18px] text-[var(--brand)]" /> Fixas
        </button>
        <button
          onClick={buscarFaturas}
          disabled={buscando}
          aria-label="Buscar faturas no e-mail agora"
          title="Buscar faturas no e-mail agora"
          className="flex items-center justify-center gap-2 border border-[var(--line)] bg-white text-[var(--ink)] text-[13px] font-bold px-3.5 py-3 rounded-[14px] disabled:opacity-60"
        >
          <Icon name="atualizar" className={`w-[18px] h-[18px] text-[var(--brand)] ${buscando ? "animate-spin" : ""}`} />
          <span className="hidden md:inline">{buscando ? "Buscando..." : "Buscar faturas"}</span>
        </button>
        <button
          onClick={onAvisos}
          aria-label="Avisos de vencimento"
          className="grid place-items-center border border-[var(--line)] bg-white px-3.5 py-3 rounded-[14px]"
        >
          <Icon name="sino" className="w-[18px] h-[18px] text-[var(--brand)]" />
        </button>
      </div>

      {avisoBusca && (
        <div
          role="status"
          className={`mt-2 text-[12.5px] font-semibold ${avisoBusca.erro ? "text-[var(--out)]" : "text-[var(--muted)]"}`}
        >
          {avisoBusca.texto}
        </div>
      )}

      <Grupo titulo="Vencidas" destaque itens={vencidas} render={(k) => (
        <ContaCard key={k.id} k={k} vis={visual(k)} hoje={hoje} onJaPaguei={onJaPaguei} />
      )} />
      <Grupo titulo="Para pagar" itens={prontas} render={(k) => (
        <ContaCard key={k.id} k={k} vis={visual(k)} hoje={hoje} onJaPaguei={onJaPaguei} />
      )} />
      <Grupo titulo="Aguardando fatura" itens={aguardando} render={(k) => (
        <AguardandoRow key={k.id} k={k} vis={visual(k)} onPreencher={onPreencherFixa} />
      )} />
      <Grupo titulo="Pagas no mês" itens={pagas} render={(k) => <PagaRow key={k.id} k={k} vis={visual(k)} />} />

      {pendentes.length === 0 && pagas.length === 0 && (
        <div className={`${CARD} p-[18px] mt-4`}>
          <div className="flex flex-col items-center text-center py-6 gap-2">
            <PersonArt className="w-[120px] h-[100px] text-[var(--brand)]" />
            <div className="font-bold">Nada a pagar por aqui</div>
            <div className="text-[12.5px] text-[var(--muted)]">Cadastre suas contas fixas ou cole o Pix de uma fatura</div>
          </div>
        </div>
      )}
    </div>
  );
}

function Resumo({ titulo, valor, cor }: { titulo: string; valor: number; cor: string }) {
  return (
    <div className={`${CARD.replace("rounded-[20px]", "rounded-2xl")} p-3 text-center`}>
      <div className="text-[11px] text-[var(--muted)] font-semibold">{titulo}</div>
      <div className="text-[16px] font-extrabold mt-1 num" style={{ color: cor }}>{fmtBRL(valor)}</div>
    </div>
  );
}

function Grupo({
  titulo,
  itens,
  render,
  destaque,
}: {
  titulo: string;
  itens: Commitment[];
  render: (k: Commitment) => React.ReactNode;
  destaque?: boolean;
}) {
  if (!itens.length) return null;
  return (
    <div>
      <div className={`text-[12px] font-extrabold uppercase tracking-wide mt-5 mb-1.5 mx-1 ${destaque ? "text-[var(--out)]" : "text-[var(--muted)]"}`}>
        {titulo} · {itens.length}
      </div>
      <div className={`${CARD} px-[14px] py-1`}>{itens.map(render)}</div>
    </div>
  );
}

function IconeConta({ vis }: { vis: { cor: string; icone: string } }) {
  return (
    <span className="w-[34px] h-[34px] shrink-0 rounded-[11px] grid place-items-center bg-[var(--surface-2)]" style={{ color: vis.cor }}>
      <Icon name={vis.icone} className="w-[19px] h-[19px]" />
    </span>
  );
}

function ContaCard({
  k,
  vis,
  hoje,
  onJaPaguei,
}: {
  k: Commitment;
  vis: { cor: string; icone: string };
  hoje: Date;
  onJaPaguei: (k: Commitment) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [mostrarQr, setMostrarQr] = useState(false);
  const [copiado, setCopiado] = useState<"pix" | "linha" | null>(null);

  const dias = diasAte(k.data_vencimento, hoje);
  const quando =
    dias < 0 ? `venceu ${fmtDataCurta(k.data_vencimento)}` : dias === 0 ? "vence hoje" : dias === 1 ? "vence amanhã" : `vence ${fmtDataCurta(k.data_vencimento)}`;
  const urgente = dias <= 0;

  useEffect(() => {
    if (!mostrarQr || !k.pix_copia_cola || qr) return;
    QRCode.toDataURL(k.pix_copia_cola, { margin: 1, width: 220, color: { dark: "#1d1640", light: "#ffffff" } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [mostrarQr, k.pix_copia_cola, qr]);

  async function copiar(tipo: "pix" | "linha", texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(tipo);
      setTimeout(() => setCopiado(null), 2200);
    } catch {
      window.prompt("Copie o código:", texto);
    }
  }

  const temCodigo = Boolean(k.pix_copia_cola || k.linha_digitavel);

  return (
    <div className="border-b border-[var(--line)] last:border-0 py-3">
      <button onClick={() => setAberto((v) => !v)} className="w-full flex items-center gap-3 text-left">
        <IconeConta vis={vis} />
        <div className="flex-1 min-w-0">
          <div className="text-[14.5px] font-semibold truncate">{k.nome}</div>
          <div className={`text-[12px] mt-0.5 ${urgente ? "text-[var(--out)] font-semibold" : "text-[var(--muted)]"}`}>
            {quando}
            {k.pix_copia_cola ? " · Pix" : k.linha_digitavel ? " · boleto" : ""}
          </div>
        </div>
        <div className="text-right flex-none">
          <div className="text-[15px] font-extrabold num">{fmtBRL(Number(k.valor))}</div>
        </div>
        <Icon name="chev" className={`w-4 h-4 flex-none text-[var(--muted)] transition-transform ${aberto ? "rotate-90" : ""}`} />
      </button>

      {aberto && (
        <div className="mt-3 pl-[46px] flex flex-col gap-2 min-w-0">
          {k.beneficiario && (
            <div className="text-[12px] text-[var(--muted)] break-words">
              Recebedor: <span className="font-semibold text-[var(--ink)]">{k.beneficiario}</span>
            </div>
          )}
          {k.referencia && <div className="text-[12px] text-[var(--muted)]">Referência {k.referencia}</div>}

          {k.pix_copia_cola && (
            <div className="flex gap-2">
              <button
                onClick={() => copiar("pix", k.pix_copia_cola!)}
                className="flex-1 flex items-center justify-center gap-2 bg-[var(--brand-soft)] text-[var(--brand)] text-[13px] font-bold py-2.5 rounded-[12px]"
              >
                <Icon name={copiado === "pix" ? "check" : "copiar"} className="w-[17px] h-[17px]" />
                {copiado === "pix" ? "Pix copiado" : "Copiar Pix"}
              </button>
              <button
                onClick={() => setMostrarQr((v) => !v)}
                aria-label="Mostrar QR Code"
                className="grid place-items-center bg-[var(--surface-2)] text-[var(--brand)] px-3 rounded-[12px]"
              >
                <Icon name="qr" className="w-[18px] h-[18px]" />
              </button>
            </div>
          )}
          {mostrarQr && qr && (
            <div className="self-center bg-white border border-[var(--line)] rounded-2xl p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="QR Code do Pix" width={200} height={200} />
            </div>
          )}

          {k.linha_digitavel && (
            <button
              onClick={() => copiar("linha", k.linha_digitavel!)}
              className="flex items-center gap-2 bg-[var(--surface-2)] text-left px-3 py-2.5 rounded-[12px]"
            >
              <Icon name={copiado === "linha" ? "check" : "codigo"} className="w-[17px] h-[17px] text-[var(--brand)] shrink-0" />
              <span className="flex-1 min-w-0">
                <span className="block text-[12.5px] font-bold text-[var(--brand)]">
                  {copiado === "linha" ? "Código copiado" : "Copiar código de barras"}
                </span>
                <span className="block text-[11px] text-[var(--muted)] num break-all">{formatarLinha(k.linha_digitavel)}</span>
              </span>
            </button>
          )}

          {!temCodigo && (
            <div className="text-[12px] text-[var(--muted)]">Sem código salvo. Pague pelo app do banco ou do fornecedor.</div>
          )}

          {dias < 0 && (
            <div className="text-[12px] text-[var(--warn)] flex items-center gap-1.5">
              <Icon name="alerta" className="w-[15px] h-[15px]" /> Paga depois do vencimento, pode ter juros e multa.
            </div>
          )}

          <button
            onClick={() => onJaPaguei(k)}
            className="mt-1 flex items-center justify-center gap-2 border border-[var(--brand)] text-[var(--brand)] text-[13px] font-bold py-2.5 rounded-[12px]"
          >
            <Icon name="check" className="w-[17px] h-[17px]" /> Já paguei
          </button>
        </div>
      )}
    </div>
  );
}

function AguardandoRow({
  k,
  vis,
  onPreencher,
}: {
  k: Commitment;
  vis: { cor: string; icone: string };
  onPreencher: (k: Commitment) => void;
}) {
  return (
    <div className="flex items-center gap-3 py-3 border-b border-[var(--line)] last:border-0">
      <IconeConta vis={vis} />
      <div className="flex-1 min-w-0">
        <div className="text-[14.5px] font-semibold truncate">{k.nome}</div>
        <div className="text-[12px] text-[var(--muted)] mt-0.5 flex items-center gap-1">
          <Icon name="relogio" className="w-[13px] h-[13px]" />
          vence {fmtDataCurta(k.data_vencimento)}
          {Number(k.valor) > 0 ? ` · cerca de ${fmtBRL(Number(k.valor))}` : ""}
        </div>
      </div>
      <button
        onClick={() => onPreencher(k)}
        className="border border-[var(--brand)] text-[var(--brand)] text-[12.5px] font-bold px-3 py-2 rounded-[11px]"
      >
        Colar fatura
      </button>
    </div>
  );
}

function PagaRow({ k, vis }: { k: Commitment; vis: { cor: string; icone: string } }) {
  return (
    <div className="flex items-center gap-3 py-3 border-b border-[var(--line)] last:border-0 opacity-80">
      <IconeConta vis={vis} />
      <div className="flex-1 min-w-0">
        <div className="text-[14.5px] font-semibold truncate">{k.nome}</div>
        <div className="text-[12px] text-[var(--in)] mt-0.5 flex items-center gap-1">
          <Icon name="check" className="w-[13px] h-[13px]" />
          paga {k.pago_em ? fmtDataCurta(k.pago_em) : ""}
        </div>
      </div>
      <div className="text-[14px] font-bold num">{fmtBRL(Number(k.valor))}</div>
    </div>
  );
}
