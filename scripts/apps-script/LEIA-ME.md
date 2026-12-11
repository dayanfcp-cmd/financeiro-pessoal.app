# Script do Google: faturas do e-mail para a tela A Pagar

O script roda na sua própria conta Google. Ele só lê os e-mails dos remetentes que você
cadastrou em **Contas fixas** no app, manda o texto e o PDF para o app e põe o marcador
`Home Care/Processado` no e-mail. Não responde, não encaminha, não apaga e não paga nada.

## Antes: no app (Vercel)

Variáveis de ambiente (Settings > Environment Variables), sem o prefixo `NEXT_PUBLIC_` nas secretas:

| Variável | O que é |
| --- | --- |
| `CONTAS_WEBHOOK_SECRET` | um texto aleatório longo (40+ caracteres); o mesmo vai no script |
| `CONTAS_USER_ID` | o id do seu usuário no Supabase (Authentication > Users) |
| `CRON_SECRET` | outro texto aleatório longo, para o aviso diário |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | chaves dos avisos no celular (`npx web-push generate-vapid-keys`) |
| `VAPID_SUBJECT` | `mailto:` + seu e-mail |
| `CONTAS_SCRIPT_URL` | opcional: endereço do app da Web do script, para o botão "Buscar faturas" |

Para gerar um segredo: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`

## Instalar o script

1. Abra https://script.google.com com a conta Google onde chegam as faturas e crie um **Novo projeto**.
2. Apague o conteúdo do `Código.gs` e cole o conteúdo de `contas.gs`.
3. Em **Configurações do projeto** (engrenagem) > **Propriedades do script**, adicione:
   - `APP_URL` = endereço do app (ex.: `https://seu-app.vercel.app`)
   - `CONTAS_WEBHOOK_SECRET` = o mesmo valor colocado na Vercel
4. Volte ao editor, escolha a função `buscarFaturas` e clique em **Executar**. O Google pede
   permissão para ler o Gmail e acessar um serviço externo: é o próprio script falando com o app.
5. Confira em **Execuções** o que aconteceu com cada e-mail.
6. Escolha a função `instalarGatilho` e clique em **Executar** uma vez. A partir daí ele roda de hora em hora.

## Botão "Buscar faturas" no app (opcional)

Para buscar na hora, sem esperar o gatilho de hora em hora:

1. No editor do script, cole a versão nova de `contas.gs` (ela tem a função `doPost`) e salve.
2. **Implantar** > **Nova implantação** > engrenagem > **App da Web**.
   - Executar como: **Eu**
   - Quem pode acessar: **Qualquer pessoa** (o script só roda com o segredo certo no corpo do pedido)
3. Clique em **Implantar**, autorize e copie o **URL do app da Web** (termina em `/exec`).
4. Na Vercel, crie `CONTAS_SCRIPT_URL` com esse endereço e faça Redeploy.

O botão fica em A Pagar, ao lado de Fixas. Só o dono (`CONTAS_USER_ID`) consegue usar. Quando mudar o
código do script, use **Implantar** > **Gerenciar implantações** > editar > **Nova versão** para o
endereço continuar o mesmo.

## Respostas do app

- `criada` / `preencheu_fixa`: a conta entrou em A Pagar.
- `ja_existia`: esse e-mail ou esse código já tinham entrado.
- `ignorado`: remetente não cadastrado em nenhuma conta fixa.
- `sem_codigo` / `sem_valor`: o e-mail não trouxe Pix nem código de barras legível; cole à mão no app.

## Endpoint de contas pendentes (para um assistente como o Muse)

`GET /api/contas/pendentes` devolve só as contas pendentes do dono (`CONTAS_USER_ID`), em JSON, sem Pix, código de barras ou dado bancário. Cada conta traz `id`, `descricao`, `valor`, `data_vencimento`, `status` (`pendente`, `vencida` ou `aguardando_fatura`), `link_pagamento` (abre A Pagar no app, com login) e `atualizado_em`.

1. Gere uma chave só para isso:
   `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`
2. Na Vercel (Settings > Environment Variables), crie `CONTAS_API_KEY_MUSE` com essa chave e faça um novo deploy.
3. No assistente, configure a chamada com o header `Authorization: Bearer <chave>` (ou `x-api-key: <chave>`).
4. Para revogar, troque o valor na Vercel e faça novo deploy; a chave antiga para de funcionar.

A chave não vale para nenhuma outra rota do app.
