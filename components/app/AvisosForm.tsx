"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import { removerInscricaoPush, salvarInscricaoPush } from "@/lib/data/actions";
import { BOTAO_PRINCIPAL, Erro } from "./formulario";

function base64UrlParaBytes(base64: string): Uint8Array {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + pad).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

type Estado = "carregando" | "sem-suporte" | "iphone-instalar" | "negado" | "desligado" | "ligado";

/** Liga os avisos de vencimento no celular (Web Push). */
export function AvisosForm() {
  const [estado, setEstado] = useState<Estado>("carregando");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [testeEnviado, setTesteEnviado] = useState(false);

  useEffect(() => {
    (async () => {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const instalado =
        window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setEstado(ios && !instalado ? "iphone-instalar" : "sem-suporte");
        return;
      }
      if (ios && !instalado) return setEstado("iphone-instalar");
      if (Notification.permission === "denied") return setEstado("negado");
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      setEstado(sub ? "ligado" : "desligado");
    })().catch(() => setEstado("sem-suporte"));
  }, []);

  async function ligar() {
    setErro(null);
    setOcupado(true);
    try {
      const chave = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!chave) throw new Error("Os avisos ainda não foram configurados no servidor.");
      const permissao = await Notification.requestPermission();
      if (permissao !== "granted") {
        setEstado(permissao === "denied" ? "negado" : "desligado");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlParaBytes(chave) as BufferSource }));
      const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      await salvarInscricaoPush({
        endpoint: json.endpoint,
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
        userAgent: navigator.userAgent.slice(0, 200),
      });
      setEstado("ligado");
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não consegui ligar os avisos.");
    } finally {
      setOcupado(false);
    }
  }

  async function desligar() {
    setOcupado(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await removerInscricaoPush(sub.endpoint);
        await sub.unsubscribe();
      }
      setEstado("desligado");
    } finally {
      setOcupado(false);
    }
  }

  async function testar() {
    setErro(null);
    setOcupado(true);
    try {
      const res = await fetch("/api/push/teste", { method: "POST" });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "O teste não foi enviado.");
      setTesteEnviado(true);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "O teste não foi enviado.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div>
      <div className="flex items-center gap-3 mb-2">
        <span className="w-[40px] h-[40px] rounded-[13px] grid place-items-center bg-[var(--brand-soft)] text-[var(--brand)]">
          <Icon name="sino" className="w-[22px] h-[22px]" />
        </span>
        <h3 className="text-[18px] font-extrabold">Avisos de vencimento</h3>
      </div>
      <p className="text-[12.5px] text-[var(--muted)] mb-4">
        Aviso neste aparelho 3 dias antes, no dia do vencimento e se a conta passar do prazo sem você marcar como paga.
      </p>

      {estado === "carregando" && <div className="text-[13px] text-[var(--muted)] py-4">Verificando...</div>}

      {estado === "iphone-instalar" && (
        <div className="bg-[var(--surface-2)] rounded-xl p-3.5 text-[13px] leading-relaxed mb-3">
          No iPhone, os avisos só funcionam com o app na tela de início. No Safari, toque em Compartilhar, depois em Adicionar à Tela de
          Início, abra o Home Care por lá e volte aqui.
        </div>
      )}

      {estado === "sem-suporte" && (
        <div className="bg-[var(--surface-2)] rounded-xl p-3.5 text-[13px] mb-3">Este navegador não aceita avisos. Abra o app pelo celular.</div>
      )}

      {estado === "negado" && (
        <div className="bg-[var(--surface-2)] rounded-xl p-3.5 text-[13px] mb-3">
          Os avisos foram bloqueados neste aparelho. Libere nas configurações do navegador, em Notificações, e volte aqui.
        </div>
      )}

      <Erro texto={erro} />

      {estado === "desligado" && (
        <button onClick={ligar} disabled={ocupado} className={BOTAO_PRINCIPAL}>
          {ocupado ? "Ligando..." : "Ligar avisos neste aparelho"}
        </button>
      )}

      {estado === "ligado" && (
        <>
          <div className="flex items-center gap-2 text-[13.5px] font-bold text-[var(--in)] mb-3">
            <Icon name="check" className="w-[18px] h-[18px]" /> Avisos ligados neste aparelho
          </div>
          <button onClick={testar} disabled={ocupado} className={BOTAO_PRINCIPAL}>
            {testeEnviado ? "Aviso de teste enviado" : "Mandar um aviso de teste"}
          </button>
          <button onClick={desligar} disabled={ocupado} className="w-full text-[13px] font-bold text-[var(--muted)] py-3">
            Desligar avisos
          </button>
        </>
      )}
    </div>
  );
}
