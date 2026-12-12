"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icons";

type Ar = {
  id: string;
  nome: string;
  ligado: boolean;
  temperaturaSala: number | null;
  alvo: number | null;
  unidade: string;
  modo: string | null;
  modos: string[];
  ventilacao: string | null;
  ventilacoes: string[];
  windfree: boolean | null;
  online: boolean;
};

const MODOS: Record<string, string> = { cool: "Frio", dry: "Desumidificar", wind: "Ventilar", fan: "Ventilar", auto: "Automático", heat: "Quente", aIComfort: "Conforto IA" };
const VENT: Record<string, string> = { auto: "Auto", low: "Baixa", medium: "Média", high: "Alta", turbo: "Turbo" };
const CARD = "bg-white rounded-[22px] shadow-[0_2px_4px_rgba(76,60,150,.05),0_14px_34px_rgba(76,60,150,.09)]";
const AZUL = "#2D8FD6";

const ERROS: Record<string, string> = {
  config: "O SmartThings ainda não foi configurado na Vercel (SMARTTHINGS_CLIENT_ID e SMARTTHINGS_CLIENT_SECRET).",
  login: "O login no SmartThings não foi concluído. Tente conectar de novo.",
};

export function ArClient({ souDono, erro }: { souDono: boolean; erro?: string }) {
  const router = useRouter();
  const [estado, setEstado] = useState<"carregando" | "desconectado" | "ok" | "erro">("carregando");
  const [ares, setAres] = useState<Ar[]>([]);
  const [aviso, setAviso] = useState<string | null>(ERROS[erro ?? ""] ?? null);

  const carregar = useCallback(async () => {
    try {
      const res = await fetch("/api/ar", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      if (!data.conectado) return setEstado("desconectado");
      setAres(data.ares);
      setEstado("ok");
    } catch (e) {
      setAviso(e instanceof Error && e.message ? e.message : "Não foi possível carregar.");
      setEstado((s) => (s === "ok" ? "ok" : "erro"));
    }
  }, []);

  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 30_000);
    return () => clearInterval(t);
  }, [carregar]);

  async function desconectar() {
    if (!window.confirm("Desconectar o SmartThings? Vai precisar entrar de novo para controlar o ar.")) return;
    await fetch("/api/ar", { method: "DELETE" });
    setEstado("desconectado");
    setAres([]);
  }

  return (
    <div className="w-full min-h-[100dvh] bg-[var(--bg,#F5F4FB)] px-5 pt-[calc(env(safe-area-inset-top)+18px)] pb-16 md:max-w-[900px] md:mx-auto md:pt-10">
      <div className="flex items-center gap-3 mb-6 min-w-0">
        <button aria-label="Voltar" onClick={() => router.push("/")} className="w-9 h-9 rounded-full bg-white border border-[#E9E7F5] grid place-items-center flex-none">
          <Icon name="chev" className="w-4 h-4 rotate-180 text-[#6E7091]" />
        </button>
        <h1 className="text-[19px] font-extrabold tracking-tight flex-1 min-w-0 truncate">Ar-condicionado</h1>
        {estado === "ok" && (
          <button aria-label="Atualizar" onClick={carregar} className="w-9 h-9 rounded-full bg-white border border-[#E9E7F5] grid place-items-center flex-none">
            <Icon name="relogio" className="w-4 h-4 text-[#6E7091]" />
          </button>
        )}
      </div>

      {aviso && (
        <div className="mb-4 rounded-2xl bg-[#FDECEC] text-[#B23B36] text-[13px] px-4 py-3 flex items-start gap-2">
          <span className="flex-1 min-w-0">{aviso}</span>
          <button onClick={() => setAviso(null)} className="font-bold flex-none">Fechar</button>
        </div>
      )}

      {estado === "carregando" && <div className="text-center text-[13px] text-[#6E7091] mt-16">Carregando...</div>}

      {estado === "erro" && (
        <div className={`${CARD} p-6 text-center`}>
          <p className="text-[14px] text-[#6E7091] mb-4">Não foi possível falar com o SmartThings agora.</p>
          <button onClick={carregar} className="px-5 py-3 rounded-2xl font-extrabold text-[14px] text-white" style={{ background: AZUL }}>Tentar de novo</button>
        </div>
      )}

      {estado === "desconectado" && (
        <div className={`${CARD} p-6 text-center md:max-w-[460px] md:mx-auto`}>
          <span className="w-14 h-14 rounded-[18px] grid place-items-center text-white mx-auto mb-4" style={{ background: "linear-gradient(150deg,#6EC3F5,#2D8FD6 55%,#1A63A8)" }}>
            <Icon name="floco" className="w-7 h-7" />
          </span>
          <h2 className="text-[17px] font-extrabold mb-1">Conectar o SmartThings</h2>
          <p className="text-[13.5px] text-[#6E7091] mb-5">Entre com a conta Samsung onde o ar está cadastrado. É só uma vez; depois o app renova o acesso sozinho.</p>
          <a href="/api/ar/conectar" className="inline-block w-full py-3.5 rounded-2xl font-extrabold text-[15px] text-white" style={{ background: AZUL }}>Conectar</a>
        </div>
      )}

      {estado === "ok" && ares.length === 0 && (
        <div className={`${CARD} p-6 text-center text-[14px] text-[#6E7091]`}>Nenhum ar-condicionado encontrado nessa conta do SmartThings.</div>
      )}

      {estado === "ok" && ares.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-[repeat(2,minmax(0,1fr))] gap-4">
          {ares.map((ar) => (
            <CartaoAr key={ar.id} inicial={ar} onErro={setAviso} onAtualizar={carregar} />
          ))}
        </div>
      )}

      {estado === "ok" && souDono && (
        <button onClick={desconectar} className="block mx-auto mt-8 text-[12.5px] font-bold text-[#6E7091] underline">Desconectar SmartThings</button>
      )}
    </div>
  );
}

function CartaoAr({ inicial, onErro, onAtualizar }: { inicial: Ar; onErro: (m: string) => void; onAtualizar: () => void }) {
  const [ar, setAr] = useState(inicial);
  const [enviando, setEnviando] = useState(false);
  const timerTemp = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ocupado = useRef(false);

  // Atualiza com o que veio do servidor, menos enquanto um comando está a caminho.
  useEffect(() => {
    if (!ocupado.current && !timerTemp.current) setAr(inicial);
  }, [inicial]);

  async function enviar(corpo: Record<string, unknown>, otimista: Partial<Ar>) {
    const antes = ar;
    setAr((a) => ({ ...a, ...otimista }));
    setEnviando(true);
    ocupado.current = true;
    try {
      const res = await fetch("/api/ar/comando", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: ar.id, ...corpo }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "O ar não respondeu.");
      setTimeout(onAtualizar, 2500);
    } catch (e) {
      setAr(antes);
      onErro(e instanceof Error ? e.message : "O ar não respondeu.");
    } finally {
      ocupado.current = false;
      setEnviando(false);
    }
  }

  function mudarTemp(delta: number) {
    const atual = ar.alvo ?? 23;
    const novo = Math.min(30, Math.max(16, Math.round(atual + delta)));
    if (novo === atual) return;
    setAr((a) => ({ ...a, alvo: novo }));
    if (timerTemp.current) clearTimeout(timerTemp.current);
    timerTemp.current = setTimeout(() => {
      timerTemp.current = null;
      enviar({ acao: "temperatura", valor: novo }, { alvo: novo });
    }, 700);
  }

  const desabilitado = !ar.online;

  return (
    <div className={`${CARD} p-5 min-w-0 ${desabilitado ? "opacity-70" : ""}`}>
      <div className="flex items-start gap-3 min-w-0">
        <div className="flex-1 min-w-0">
          <div className="text-[16px] font-extrabold tracking-tight truncate">{ar.nome}</div>
          <div className="text-[12px] text-[#6E7091] mt-0.5">
            {!ar.online ? "Sem conexão" : ar.ligado ? `Ligado${ar.modo && MODOS[ar.modo] ? ` · ${MODOS[ar.modo]}` : ""}` : "Desligado"}
            {ar.temperaturaSala !== null && ` · Sala ${ar.temperaturaSala}°`}
          </div>
        </div>
        <button
          aria-label={ar.ligado ? "Desligar" : "Ligar"}
          disabled={desabilitado || enviando}
          onClick={() => enviar({ acao: ar.ligado ? "desligar" : "ligar" }, { ligado: !ar.ligado })}
          className="w-[52px] h-[52px] rounded-full grid place-items-center flex-none transition active:scale-95 disabled:opacity-60"
          style={ar.ligado ? { background: AZUL, color: "#fff", boxShadow: "0 8px 20px rgba(45,143,214,.35)" } : { background: "#F3F2F8", color: "#6E7091" }}
        >
          <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round"><path d="M12 3v8 M6.3 6.8a8 8 0 1 0 11.4 0" /></svg>
        </button>
      </div>

      <div className={`flex items-center justify-between mt-5 ${ar.ligado ? "" : "opacity-50"}`}>
        <button aria-label="Diminuir temperatura" disabled={desabilitado || !ar.ligado} onClick={() => mudarTemp(-1)} className="w-12 h-12 rounded-full bg-[#F3F2F8] text-[22px] font-extrabold text-[#1A63A8] disabled:opacity-50">−</button>
        <div className="text-center">
          <div className="text-[44px] font-extrabold tracking-tight leading-none tabular-nums">{ar.alvo ?? "--"}<span className="text-[22px] align-top">°</span></div>
          <div className="text-[11.5px] text-[#6E7091] mt-1">temperatura desejada</div>
        </div>
        <button aria-label="Aumentar temperatura" disabled={desabilitado || !ar.ligado} onClick={() => mudarTemp(1)} className="w-12 h-12 rounded-full bg-[#F3F2F8] text-[22px] font-extrabold text-[#1A63A8] disabled:opacity-50">+</button>
      </div>

      {ar.modos.length > 0 && (
        <Opcoes titulo="Modo" valores={ar.modos} nomes={MODOS} atual={ar.modo} desabilitado={desabilitado || !ar.ligado} onEscolher={(m) => enviar({ acao: "modo", valor: m }, { modo: m })} />
      )}
      {ar.ventilacoes.length > 0 && (
        <Opcoes titulo="Ventilação" valores={ar.ventilacoes} nomes={VENT} atual={ar.ventilacao} desabilitado={desabilitado || !ar.ligado} onEscolher={(v) => enviar({ acao: "ventilacao", valor: v }, { ventilacao: v })} />
      )}

      {ar.windfree !== null && (
        <div className="flex items-center justify-between mt-4 pt-4 border-t border-[#E9E7F5]">
          <div className="min-w-0">
            <div className="text-[14px] font-bold">WindFree</div>
            <div className="text-[11.5px] text-[#6E7091]">Resfria sem vento direto</div>
          </div>
          <button
            aria-label="WindFree"
            disabled={desabilitado || !ar.ligado || enviando}
            onClick={() => enviar({ acao: "windfree", valor: !ar.windfree }, { windfree: !ar.windfree })}
            className={`w-[46px] h-[27px] rounded-full relative transition flex-none disabled:opacity-40 ${ar.windfree ? "bg-[#2D8FD6]" : "bg-[#E9E7F5]"}`}
          >
            <span className={`absolute top-[3px] w-[21px] h-[21px] rounded-full bg-white shadow transition-all ${ar.windfree ? "left-[22px]" : "left-[3px]"}`} />
          </button>
        </div>
      )}
    </div>
  );
}

function Opcoes({ titulo, valores, nomes, atual, desabilitado, onEscolher }: { titulo: string; valores: string[]; nomes: Record<string, string>; atual: string | null; desabilitado: boolean; onEscolher: (v: string) => void }) {
  const conhecidos = valores.filter((v) => nomes[v]);
  if (conhecidos.length === 0) return null;
  return (
    <div className="mt-4">
      <div className="text-[12px] font-bold text-[#6E7091] mb-2">{titulo}</div>
      <div className="flex flex-wrap gap-2">
        {conhecidos.map((v) => (
          <button
            key={v}
            disabled={desabilitado}
            onClick={() => v !== atual && onEscolher(v)}
            className={`px-3.5 py-2 rounded-full text-[13px] font-bold transition disabled:opacity-50 ${v === atual ? "bg-[#2D8FD6] text-white" : "bg-[#F3F2F8] text-[#3B3D5C]"}`}
          >
            {nomes[v]}
          </button>
        ))}
      </div>
    </div>
  );
}
