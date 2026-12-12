# Ar-condicionado pelo SmartThings — configuração (uma vez)

O módulo **Ar-condicionado** (`/ar`) fala com a API oficial do SmartThings. O token pessoal
(PAT) do SmartThings vale só 24h, então o app usa login OAuth com renovação automática.
Para isso o dono cria um "app de integração" (OAuth-In) na conta Samsung dele.

## 1. Criar o app de integração (no computador)

1. Instale o Node.js (se ainda não tiver) e rode no terminal:
   `npm install -g @smartthings/cli`
2. Rode `smartthings apps:create`. Na primeira vez abre o navegador para entrar na conta
   Samsung (a mesma onde o ar aparece no app SmartThings).
3. Responda:
   - Tipo: **OAuth-In App**
   - Nome: `Home Care` (qualquer um) e uma descrição curta
   - Ícone e Target URL: deixe em branco (Enter)
   - Escopos: marque `r:devices:*`, `x:devices:*` e `r:locations:*`
   - Redirect URI: `https://financeiro-pessoal-app-six.vercel.app/api/ar/callback`
     (se usar outro domínio, ex. `homecare-kad.vercel.app`, adicione também esse com
     `/api/ar/callback`; o app usa o domínio em que você está aberto)
4. No fim aparecem **OAuth Client Id** e **OAuth Client Secret**. O secret só aparece
   uma vez: copie na hora.

## 2. Vercel (Settings > Environment Variables)

- `SMARTTHINGS_CLIENT_ID` = OAuth Client Id
- `SMARTTHINGS_CLIENT_SECRET` = OAuth Client Secret
- (opcional) `SMARTTHINGS_REDIRECT_URI` para fixar um único endereço de retorno.

Depois, faça um Redeploy.

## 3. Supabase

Rodar `supabase/migrations/007_ar_condicionado.sql` no SQL Editor.

## 4. No app

1. Usuários > editar você > ligar **Ar-condicionado**.
2. Início > Ar-condicionado > **Conectar** > entrar na conta Samsung > Autorizar.

## Problemas conhecidos

- O acesso de renovação vence se o módulo ficar ~30 dias sem uso; aí a tela pede
  "Conectar" de novo.
- Alguns usuários relatam erro 403 ao criar app pelo CLI com conta pessoal. Se acontecer,
  tente de novo com `smartthings login` e depois `smartthings apps:create`.
