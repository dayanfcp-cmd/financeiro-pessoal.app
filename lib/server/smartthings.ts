// Cliente do SmartThings (Samsung) para o módulo Ar-condicionado. Só servidor.
//
// Login OAuth de um "API Access app" criado pelo dono (SMARTTHINGS_CLIENT_ID e
// SMARTTHINGS_CLIENT_SECRET na Vercel). O token de acesso vale 24h; o de
// renovação muda a cada uso, então gravamos os dois de novo a cada renovação.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const API = "https://api.smartthings.com/v1";
const TOKEN_URL = "https://api.smartthings.com/oauth/token";
export const AUTHORIZE_URL = "https://api.smartthings.com/oauth/authorize";
export const ESCOPOS = "r:devices:* x:devices:* r:locations:*";

export function credenciais() {
  const id = process.env.SMARTTHINGS_CLIENT_ID?.trim();
  const segredo = process.env.SMARTTHINGS_CLIENT_SECRET?.trim();
  return id && segredo ? { id, segredo } : null;
}

export function redirectUri(origem: string) {
  return process.env.SMARTTHINGS_REDIRECT_URI?.trim() || `${origem}/api/ar/callback`;
}

/** Perfil logado com acesso ao módulo "ar". Devolve ids ou null. */
export async function exigirModuloAr(): Promise<{ userId: string; householdId: string } | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: perfil } = await supabase.from("profiles").select("household_id, modulos").eq("id", user.id).single();
  if (!perfil || !(perfil.modulos as string[]).includes("ar")) return null;
  return { userId: user.id, householdId: perfil.household_id as string };
}

type RespostaToken = { access_token: string; refresh_token: string; expires_in: number };

async function pedirToken(corpo: Record<string, string>): Promise<RespostaToken> {
  const c = credenciais();
  if (!c) throw new Error("SmartThings não configurado no servidor.");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      Authorization: "Basic " + Buffer.from(`${c.id}:${c.segredo}`).toString("base64"),
    },
    body: new URLSearchParams({ ...corpo, client_id: c.id }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`SmartThings recusou o login (${res.status}).`);
  return res.json();
}

async function gravar(admin: SupabaseClient, householdId: string, t: RespostaToken, userId?: string) {
  const { error } = await admin.from("smartthings_conexao").upsert({
    household_id: householdId,
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    expira_em: new Date(Date.now() + (t.expires_in - 300) * 1000).toISOString(),
    ...(userId ? { conectado_por: userId } : {}),
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error("Não foi possível salvar a conexão do SmartThings.");
}

export async function trocarCodigo(householdId: string, userId: string, code: string, redirect: string) {
  const t = await pedirToken({ grant_type: "authorization_code", code, redirect_uri: redirect });
  await gravar(createAdminClient(), householdId, t, userId);
}

/** Token válido da casa, renovando se venceu. null = casa não conectada. */
async function tokenDaCasa(householdId: string): Promise<string | null> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("smartthings_conexao")
    .select("access_token, refresh_token, expira_em")
    .eq("household_id", householdId)
    .maybeSingle();
  if (!data) return null;
  if (Date.parse(data.expira_em) > Date.now()) return data.access_token;
  try {
    const t = await pedirToken({ grant_type: "refresh_token", refresh_token: data.refresh_token });
    await gravar(admin, householdId, t);
    return t.access_token;
  } catch (err) {
    // Renovação perdida (ex.: mais de 30 dias sem uso): pede para conectar de novo.
    console.error("[ar] renovação do SmartThings falhou", err);
    await admin.from("smartthings_conexao").delete().eq("household_id", householdId);
    return null;
  }
}

export class NaoConectado extends Error {}

async function api<T>(householdId: string, caminho: string, init?: RequestInit): Promise<T> {
  const token = await tokenDaCasa(householdId);
  if (!token) throw new NaoConectado();
  const res = await fetch(API + caminho, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
    cache: "no-store",
  });
  if (res.status === 401) throw new NaoConectado();
  if (!res.ok) throw new Error(`SmartThings respondeu ${res.status}.`);
  return res.json();
}

export type ArEstado = {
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
  windfree: boolean | null; // null = aparelho não informa
  online: boolean;
};

type Atributo = { value?: unknown; unit?: string };
type Status = { components?: { main?: Record<string, Record<string, Atributo>> } };

function lerEstado(id: string, nome: string, s: Status, online: boolean): ArEstado {
  const m = s.components?.main ?? {};
  const v = (cap: string, attr: string) => m[cap]?.[attr]?.value;
  const lista = (x: unknown) => (Array.isArray(x) ? (x as string[]) : []);
  const opcional = v("custom.airConditionerOptionalMode", "acOptionalMode");
  const suportaWindFree = lista(v("custom.airConditionerOptionalMode", "supportedAcOptionalMode")).includes("windFree");
  return {
    id,
    nome,
    ligado: v("switch", "switch") === "on",
    temperaturaSala: typeof v("temperatureMeasurement", "temperature") === "number" ? (v("temperatureMeasurement", "temperature") as number) : null,
    alvo: typeof v("thermostatCoolingSetpoint", "coolingSetpoint") === "number" ? (v("thermostatCoolingSetpoint", "coolingSetpoint") as number) : null,
    unidade: m.thermostatCoolingSetpoint?.coolingSetpoint?.unit ?? "C",
    modo: (v("airConditionerMode", "airConditionerMode") as string) ?? null,
    modos: lista(v("airConditionerMode", "supportedAcModes")),
    ventilacao: (v("airConditionerFanMode", "fanMode") as string) ?? null,
    ventilacoes: lista(v("airConditionerFanMode", "supportedAcFanModes")),
    windfree: suportaWindFree ? opcional === "windFree" : null,
    online,
  };
}

/** Lista os ar-condicionados da conta com o estado atual. */
export async function listarAres(householdId: string): Promise<ArEstado[]> {
  const { items } = await api<{ items: { deviceId: string; label?: string; name?: string }[] }>(
    householdId,
    "/devices?capability=airConditionerMode"
  );
  return Promise.all(
    items.map(async (d) => {
      const [status, saude] = await Promise.all([
        api<Status>(householdId, `/devices/${d.deviceId}/status`),
        api<{ state?: string }>(householdId, `/devices/${d.deviceId}/health`).catch(() => ({ state: "ONLINE" })),
      ]);
      return lerEstado(d.deviceId, d.label || d.name || "Ar-condicionado", status, saude.state !== "OFFLINE");
    })
  );
}

export type Acao =
  | { acao: "ligar" }
  | { acao: "desligar" }
  | { acao: "temperatura"; valor: number }
  | { acao: "modo"; valor: string }
  | { acao: "ventilacao"; valor: string }
  | { acao: "windfree"; valor: boolean };

function comando(a: Acao) {
  switch (a.acao) {
    case "ligar": return { capability: "switch", command: "on" };
    case "desligar": return { capability: "switch", command: "off" };
    case "temperatura": return { capability: "thermostatCoolingSetpoint", command: "setCoolingSetpoint", arguments: [a.valor] };
    case "modo": return { capability: "airConditionerMode", command: "setAirConditionerMode", arguments: [a.valor] };
    case "ventilacao": return { capability: "airConditionerFanMode", command: "setFanMode", arguments: [a.valor] };
    case "windfree": return { capability: "custom.airConditionerOptionalMode", command: "setAcOptionalMode", arguments: [a.valor ? "windFree" : "off"] };
  }
}

export async function enviarComando(householdId: string, deviceId: string, a: Acao) {
  await api(householdId, `/devices/${deviceId}/commands`, {
    method: "POST",
    body: JSON.stringify({ commands: [{ component: "main", ...comando(a) }] }),
  });
}

export async function desconectar(householdId: string) {
  await createAdminClient().from("smartthings_conexao").delete().eq("household_id", householdId);
}
