import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { enviarParaUsuario, pushConfigurado } from "@/lib/server/push";

export const runtime = "nodejs";

/** Manda um aviso de teste para os aparelhos do usuário logado. */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  if (!pushConfigurado()) return NextResponse.json({ error: "Os avisos ainda não foram configurados no servidor." }, { status: 500 });

  const n = await enviarParaUsuario(createAdminClient(), user.id, {
    titulo: "Avisos ligados",
    corpo: "É assim que vou te lembrar das contas perto do vencimento.",
    tag: "teste",
    url: "/financeiro",
  });
  if (n === 0) return NextResponse.json({ error: "Nenhum aparelho com avisos ligados." }, { status: 404 });
  return NextResponse.json({ enviados: n });
}
