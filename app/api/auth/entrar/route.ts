import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const CREDENCIAIS_INVALIDAS = "Usuário/e-mail ou senha incorretos.";
const FALHA_TEMPORARIA = "Não foi possível verificar o seu usuário agora. Tente entrar com o e-mail completo.";

function normalizar(value: string) {
  return value.trim().toLowerCase().replace(/^@/, "");
}

/**
 * Login por nome de usuário feito no servidor.
 * O e-mail ligado ao usuário nunca vai para o navegador: o servidor acha o
 * e-mail, faz o login e grava a sessão nos cookies da resposta.
 * Usuário inexistente e senha errada dão a mesma mensagem, para não revelar
 * quais usuários existem. Falhas de configuração (chave, banco) são
 * registradas no log da Vercel e aparecem com outra mensagem na tela.
 */
export async function POST(req: NextRequest) {
  const { identifier, senha } = (await req.json().catch(() => ({}))) as { identifier?: string; senha?: string };
  const value = normalizar(identifier || "");
  if (!value || !senha) return NextResponse.json({ error: "Informe usuário e senha." }, { status: 400 });

  let email = value;
  if (!value.includes("@")) {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
      console.error("[entrar] SUPABASE_SERVICE_ROLE_KEY ausente no servidor");
      return NextResponse.json({ error: FALHA_TEMPORARIA }, { status: 500 });
    }
    const admin = createAdminClient();
    const { data: perfis, error } = await admin.from("profiles").select("id").ilike("username", value).limit(2);
    if (error) {
      console.error("[entrar] erro ao buscar username em profiles:", error.code, error.message);
      return NextResponse.json({ error: FALHA_TEMPORARIA }, { status: 500 });
    }
    if (!perfis || perfis.length === 0) {
      return NextResponse.json({ error: CREDENCIAIS_INVALIDAS }, { status: 401 });
    }
    if (perfis.length > 1) {
      console.error("[entrar] username duplicado em profiles");
      return NextResponse.json({ error: FALHA_TEMPORARIA }, { status: 500 });
    }
    const { data: authUser, error: authError } = await admin.auth.admin.getUserById(perfis[0].id);
    if (authError || !authUser.user?.email) {
      console.error("[entrar] perfil sem login correspondente no Auth:", authError?.message);
      return NextResponse.json({ error: FALHA_TEMPORARIA }, { status: 500 });
    }
    email = authUser.user.email;
  }

  const supabase = await createClient();
  const { error: loginError } = await supabase.auth.signInWithPassword({ email, password: senha });
  if (loginError) {
    if (loginError.message.includes("Invalid login credentials")) {
      return NextResponse.json({ error: CREDENCIAIS_INVALIDAS }, { status: 401 });
    }
    console.error("[entrar] erro no login:", loginError.message);
    return NextResponse.json({ error: loginError.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
