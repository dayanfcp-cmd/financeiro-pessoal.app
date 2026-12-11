// Envio de notificações (Web Push) para os aparelhos de um usuário. Só servidor.

import * as webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";

export type AvisoPush = { titulo: string; corpo: string; tag?: string; url?: string };

let configurado = false;
export function pushConfigurado(): boolean {
  if (configurado) return true;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const contato = process.env.VAPID_SUBJECT || "mailto:avisos@example.com";
  if (!pub || !priv) return false;
  webpush.setVapidDetails(contato, pub, priv);
  configurado = true;
  return true;
}

/** Manda o aviso para todos os aparelhos do usuário. Remove inscrições que expiraram. Devolve quantos receberam. */
export async function enviarParaUsuario(admin: SupabaseClient, userId: string, aviso: AvisoPush): Promise<number> {
  if (!pushConfigurado()) throw new Error("Chaves VAPID não configuradas.");
  const { data: inscricoes } = await admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", userId);
  let ok = 0;
  for (const s of inscricoes ?? []) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(aviso),
        { TTL: 60 * 60 * 12, urgency: "normal" }
      );
      ok++;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await admin.from("push_subscriptions").delete().eq("id", s.id);
    }
  }
  return ok;
}
