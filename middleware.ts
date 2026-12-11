import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Rotas que funcionam sem login.
// /api/contas/entrada, /api/contas/pendentes e /api/cron se protegem com chave própria (script do Google, assistente externo e agendador da Vercel).
const PUBLICAS = ["/entrar", "/api/auth", "/api/contas/entrada", "/api/contas/pendentes", "/api/cron"];

/**
 * Renova a sessão do Supabase a cada requisição (Server Components não gravam
 * cookie) e manda para /entrar quem não está logado.
 */
export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Não colocar código entre createServerClient e getUser (recomendação do Supabase).
  const { data: { user } } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const publica = PUBLICAS.some((p) => path === p || path.startsWith(`${p}/`));
  if (!user && !publica) {
    if (path.startsWith("/api/")) {
      return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
    }
    const url = request.nextUrl.clone();
    url.pathname = "/entrar";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    // Tudo, menos arquivos estáticos e o manifesto/ícones do PWA.
    "/((?!_next/static|_next/image|favicon.ico|manifest.json|sw.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
