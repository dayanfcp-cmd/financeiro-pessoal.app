# AI HANDOFF — Claude ↔ ChatGPT

Este arquivo é o caderno de passagem entre os agentes de IA que trabalham no projeto.

## Regras

- Claude deve registrar notas para ChatGPT/Codex.
- ChatGPT/Codex deve registrar notas para Claude.
- Sempre leia este arquivo antes de uma tarefa relevante.
- Sempre atualize este arquivo ao terminar uma tarefa relevante.
- Nunca registrar senhas, tokens, chaves de API, service-role keys ou outros segredos.
- Manter as notas mais recentes no topo.

---

## 2026-12-12 — Claude

**Tarefa:** Novo módulo Ar-condicionado (Samsung WindFree via SmartThings), branch `feat/ar-condicionado`.

**Decisões:**
- API oficial do SmartThings. PAT vale só 24h, então é OAuth (app OAuth-In criado pelo dono no CLI) com refresh token. O refresh token troca a cada uso: sempre gravar o par novo.
- Tokens ficam em `smartthings_conexao` (um por casa), RLS ligada sem política: só o servidor (service role) acessa. Navegador nunca vê token.
- Novo id de módulo `ar` em `profiles.modulos` (liga em Usuários).

**Alterações:**
- `supabase/migrations/007_ar_condicionado.sql` (tabela nova).
- `lib/server/smartthings.ts`: OAuth, renovação, lista de ares (`capability=airConditionerMode`), status e comandos (switch, thermostatCoolingSetpoint, airConditionerMode, airConditionerFanMode, custom.airConditionerOptionalMode para WindFree).
- Rotas `app/api/ar` (GET lista, DELETE desconecta), `/conectar`, `/callback` (state em cookie), `/comando` (POST validado: temperatura 16 a 30).
- Tela `app/ar` + `components/app/ArClient.tsx`: cartão por aparelho, liga/desliga, temperatura (+/−, envia após 0,7s), modo, ventilação, WindFree; 1 coluna no celular, 2 no computador; atualiza a cada 30s.
- `Launcher.tsx`, `UsuariosClient.tsx`, `icons.tsx` (ícone `floco`), `lib/types/database.ts`.
- Passo a passo do dono: `scripts/smartthings/LEIA-ME.md`.

**Pendências:** dono criar o app OAuth-In, colar `SMARTTHINGS_CLIENT_ID`/`SMARTTHINGS_CLIENT_SECRET` na Vercel, rodar a migração 007, ligar o módulo para si e conectar. Não testado contra um aparelho real (sem credenciais aqui).

**Riscos:** se `profiles.modulos` tiver check constraint no banco, incluir `ar`. Nomes de modos do WindFree podem variar por modelo; a tela mostra só os que o aparelho informa e que têm tradução.

---

## 2026-12-11 — Claude

**Tarefa:** Mostrar o QR Code do Pix (e o código de barras do boleto) direto no card da conta em A pagar, para ler com a câmera de outro celular (branch `feat/qr-pix-nas-contas`).

**Alterações:**
- `components/app/ContasDoMes.tsx`: ao abrir a conta, o QR do Pix aparece logo abaixo de "Copiar Pix" (antes ficava escondido atrás de um botão). QR em preto puro, margem de 4 módulos, 480px gerado e mostrado com 220px (até 100% da largura).
- Novo `components/app/CodigoDeBarras.tsx`: desenha o código de barras do boleto (Intercalado 2 de 5, padrão Febraban) em SVG, abaixo do botão "Copiar código de barras". Conferido decodificando com o ITFReader do `@zxing/library`.
- `lib/util/boleto.ts`: nova `linhaParaBarras` (linha 47 bancária ou 48 convênio para os 44 dígitos das barras).

**Riscos:** barras na tela do celular podem ser difíceis de ler (a dica pede para deitar o celular e aumentar o brilho). O Pix continua sendo o caminho principal.

**Próximo passo:** Dayan testar no celular com uma conta de energia e outra de internet.

---

## 2026-12-11 — Claude

**Tarefa:** Muse: código de pagamento no aviso e "paguei" pelo Muse (branch `feat/muse-codigo-e-paguei`).

**Decisão do dono:** ele quer o Pix copia e cola e a linha digitável no WhatsApp, separados para copiar, e quer avisar o Muse que pagou para a conta sair do app. Isso desfaz a regra anterior de não expor o código de pagamento em `/api/contas/pendentes`.

**Alterações:**
- `app/api/contas/pendentes`: devolve `pix_copia_cola` e `linha_digitavel` (null quando a fatura não chegou).
- Nova `app/api/contas/pendentes/pagar` (POST, mesma chave `CONTAS_API_KEY_MUSE`): `{ id, data_pagamento? }` marca status `pago` e `pago_em`. Só para conta do `CONTAS_USER_ID` em status pendente; conta já paga responde ok com `ja_estava_paga`. Não cria transação (o assistente não sabe a conta de origem); `desfazerPagamento` no app já lida com `matched_transaction_id` nulo. Log `[contas/pagar]` na Vercel.
- OpenAPI e `scripts/muse/LEIA-ME.md` atualizados.
- Muse (fora do repo): rotina diária 9h com `dias=3`, lembra todo dia até pagar, conta por conta com link e total.

**Riscos:** a chave do Muse agora também escreve. Se vazar, alguém pode marcar contas como pagas (some do lembrete). Para cortar, trocar `CONTAS_API_KEY_MUSE` na Vercel.

**Pendências:** depois do merge, pedir ao Muse para reler a descrição OpenAPI e usar o POST; `CRON_SECRET` e VAPID ainda não existem na Vercel.

---

## 2026-12-11 — Claude

**Tarefa:** Lembretes de vencimento pelo Muse (IA da Meta) (branch `feat/muse-lembretes`).

**Contexto:** o app do Muse não usa MCP próprio do usuário; ele monta um "conector personalizado" a partir de uma API e guarda a chave no cofre dele. Lembretes e rotinas do Muse chegam como mensagem na conversa com o Muse. Não confirmado em documentação da Meta se uma rotina agendada pode chamar um conector personalizado; testar.

**Alterações:**
- `app/api/contas/pendentes`: parâmetro opcional `?dias=N` (0 a 60, só o que vence até hoje+N mais as vencidas), campo `dias_para_vencer` em cada conta e `hoje` na resposta. Sem o parâmetro, igual a antes.
- Nova `app/api/contas/pendentes/openapi`: descrição OpenAPI pública (sem dados nem segredo) para o Muse montar o conector. Já é pública pelo prefixo no middleware.
- `app/api/cron/avisos-vencimento`: a partir do dia 24 cria também as contas fixas do mês seguinte (Nubank do dia 3 precisa existir antes da virada para o aviso de 3 dias e para o Muse). Antes do dia 24 não, para não inflar o "A pagar" da tela Início.
- `scripts/muse/LEIA-ME.md`: passos do lado do Muse.

**Pendências:** confirmar `CONTAS_API_KEY_MUSE` na Vercel; criar o conector e a rotina diária no Muse; ver se a rotina consegue chamar o conector sozinha.

---

## 2026-12-11 — Claude

**Tarefa:** App "esticando e desesticando" ao trocar de aba; melhorar design e corrigir bugs (branch `fix/layout-estavel-design`).

**Causas encontradas:**
- Barra de rolagem aparecia e sumia conforme a aba tinha conteúdo curto ou longo, mudando a largura da página no computador.
- Itens flex sem `min-w-0` e grid `1.55fr 1fr` (sem `minmax(0, …)`) deixavam texto longo (nomes, valores, recebedor) alargar a página.
- Campos com fonte menor que 16px fazem o iPhone dar zoom ao tocar e a tela fica ampliada.
- Trocar de aba mantinha a rolagem da aba anterior (tela "pulava").

**Alterações:**
- `app/globals.css`: `scrollbar-gutter: stable`, `overflow-x: clip` em html/body, `text-size-adjust: 100%`, campos com 16px no celular, utilitários `.card`, `.no-scrollbar`, `.fade-in`.
- `Shell.tsx`: `min-w-0`, `100dvh`, volta ao topo ao trocar de aba, setas de mês com ícone SVG, nav inferior translúcida.
- `AtividadesV2Client.tsx`: agora tem as duas visões (menu lateral no computador, barra inferior no celular), botão Sair no cabeçalho (o `LogoutButton` flutuante saiu da página), selo de período duplicado removido, classe quebrada `border-[#E9E7F5` corrigida, editar/excluir com ícones, menu "Adiantar" posicionado na linha, Semana abre no dia de São Paulo, emoji do microfone trocado por ícone.
- `UsuariosClient.tsx`: emojis trocados por ícones (regra do dono: nada de emoji).
- `Sheet.tsx`: no computador uma faixa da gaveta fechada aparecia no canto; agora some de verdade.
- `AppClient.tsx` e `ContasDoMes.tsx`: `min-w-0`/`truncate`/`flex-none` nas linhas, grid com `minmax(0,…)`, saldo com tamanho fluido.
- `components/icons.tsx`: ícones `editar`, `lixeira`, `microfone`, `camera`.

**Pendências:** `AtividadesClient.tsx` e `ImportarFaturaForm.tsx` continuam sem uso (podem ser apagados). Página de Usuários ainda é coluna única no computador.

---

## 2026-12-11 — Claude

**Tarefa:** Central de contas do mês na tela A Pagar (Pix copia e cola, código de barras, contas fixas, entrada por e-mail e aviso no celular).

**Alterações (branch `feat/central-contas`):**
- `supabase/migrations/006_central_contas.sql` (idempotente; primeira migração versionada): `recurring_bills` (contas fixas), colunas novas em `commitments` (pix_copia_cola, linha_digitavel, beneficiario, origem, aguardando_fatura, competencia, recurring_bill_id, email_message_id, pago_em, receipt_id), `push_subscriptions`, `commitment_alerts`. **Precisa rodar no SQL Editor do Supabase.**
- `lib/util/pix.ts` (BR Code + CRC16), `lib/util/boleto.ts` (fator de vencimento com o ciclo novo de 22/02/2025, DV módulo 11, linha de convênio de 48 dígitos), `lib/util/codigo-pagamento.ts` (lê Pix/linha/valor/vencimento de qualquer texto).
- `lib/data/faturas.ts`: `registrarFatura` (preenche o lugar "aguardando fatura" da conta fixa do mês; dedup por código) e `garantirContasDoMes`.
- Ações: `salvarConta`, `registrarPagamento` ("Já paguei": escolhe a conta de origem, comprovante opcional), `desfazerPagamento`, `cancelarConta`, `prepararMes`, CRUD de contas fixas, inscrição de push. `marcarComoPago` ficou sem uso na tela.
- UI: `ContasDoMes` (A Pagar filtrada pelo mês + vencidas anteriores, copiar Pix, QR, copiar código), `AdicionarContaForm`, `RegistrarPagamentoForm`, `ContasFixasForm`, `AvisosForm`; ícones novos em `components/icons.tsx`. Mais > "Importar fatura" virou "Adicionar conta a pagar" (o `ImportarFaturaForm` antigo ficou sem uso).
- E-mail: `app/api/contas/entrada` (GET remetentes / POST fatura, header `x-contas-secret`, só remetente cadastrado em conta fixa) + `scripts/apps-script/contas.gs` e `LEIA-ME.md` (roda na conta Google do dono).
- Avisos: `public/sw.js`, `lib/server/push.ts` (web-push), `app/api/push/teste`, `app/api/cron/avisos-vencimento` + `vercel.json` (11:00 UTC). Middleware: públicas `/api/contas/entrada` e `/api/cron` (cada uma com segredo próprio) e `sw.js` fora do matcher.
- Dependências novas: `qrcode`, `web-push` (+ tipos).
- Leitura externa: `app/api/contas/pendentes` (GET, só leitura, chave em `Authorization: Bearer` ou `x-api-key`; devolve id, descricao, valor, data_vencimento, status pendente|vencida|aguardando_fatura, link_pagamento para `/financeiro?aba=pagar` e atualizado_em; nunca Pix, linha digitável ou dado bancário). A 006 ganhou `commitments.updated_at` com trigger. `/financeiro?aba=pagar|cartoes|mais` abre direto na aba.

**Variáveis na Vercel (nomes, sem valores):** `CONTAS_WEBHOOK_SECRET`, `CONTAS_USER_ID`, `CRON_SECRET`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CONTAS_API_KEY_MUSE` (chave só do endpoint de pendentes; trocar quando quiser revogar), `APP_URL` (opcional, base do link_pagamento).

**Regras:** o app nunca paga; Gmail só leitura pelo script; repo é público, então nada de faturas reais ou segredos em teste/fixture.

**Pendências:** rodar a 006; configurar variáveis; instalar o script; ligar avisos no celular (iPhone exige o app na tela de início).

---

## 2026-12-11 — Claude

**Tarefa:** Login com nome de usuário ("dayan") dava "Usuário ou e-mail não encontrado" em produção.

**Diagnóstico:** `/api/auth/resolve-login` buscava `profiles.username` com a service role e devolvia 404 com a mesma mensagem para qualquer falha (erro de chave/banco, perfil duplicado, perfil ausente), escondendo a causa. A rota também entregava o e-mail de qualquer username a quem perguntasse, sem login. Causa exata em produção não confirmada (provável: SUPABASE_SERVICE_ROLE_KEY de produção errada/trocada; alternativa: username do perfil alterado ou duplicado).

**Alterações:**
- Removida `app/api/auth/resolve-login/route.ts` (vazava e-mail).
- Nova `app/api/auth/entrar/route.ts`: login por username feito no servidor (acha o e-mail com service role, `signInWithPassword` no client SSR, sessão vai nos cookies). E-mail nunca volta ao navegador. Usuário inexistente e senha errada dão a mesma mensagem. Falha de configuração (chave ausente, erro do banco, username duplicado, perfil sem login) é registrada no log da Vercel com prefixo `[entrar]` e mostra "Não foi possível verificar o seu usuário agora".
- `app/entrar/page.tsx`: e-mail completo continua com login direto no navegador; username vai para `/api/auth/entrar`.

**Pendências/riscos:** se aparecer "Não foi possível verificar o seu usuário agora", ver o log `[entrar]` na Vercel e conferir a SUPABASE_SERVICE_ROLE_KEY de Production (e redeploy após trocar).

---

## 2026-11-29 — Claude

**Tarefa:** Descobrir por que o deploy da Vercel quebrava (main e PR #1 Controle de TVs).

**Diagnóstico:** desde 2026-09-01 todo build falhava em `AtividadesV2Client.tsx`: `ActivityPeriod` não importado e chave `periodo` duplicada no update da edição. A duplicação vinha do workflow `.github/workflows/integrate-activity-panel.yml`, que reescrevia o arquivo via Python a cada push na main (substituição não idempotente). Produção estava servindo um "rebuild" antigo.

**Alterações (branch `fix/build-vercel`, commit `f5bc0ec`):**
- `AtividadesV2Client.tsx`: import de `ActivityPeriod`; removido `periodo,periodo`.
- Removido o workflow que reescrevia código. **Não recriar** patch automático de código por Action.
- Novo `middleware.ts` (Next 15): renova sessão Supabase e manda para `/entrar` quem não está logado (públicas: `/entrar`, `/api/auth/*`). O README citava `proxy.ts`, que não existia.

**Pendências:** merge na main; rebase do PR #1 (Controle de TVs) — ele força o módulo para todos os usuários, ignorando `modulos`; schema do Supabase não está versionado no repo (sem pasta `supabase/migrations`).

---

## 2026-08-29 — ChatGPT

**Tarefa:** Corrigir lentidão ao abrir Atividades para Anna e remover perfil Dayan duplicado.

**Diagnóstico:** `app/atividades/page.tsx` fazia `getUser()` e depois `getMeuPerfil()`, o que repetia a consulta ao Supabase Auth. Além disso, havia dois perfis Dayan na mesma casa; o perfil antigo não tinha atividades nem referências de dados.

**Alterações:**
- `app/atividades/page.tsx`: removido o `getUser()` redundante; `getMeuPerfil()` já valida a sessão e retorna o perfil.
- `components/app/Launcher.tsx`: adicionada pré-carga (`router.prefetch`) das rotas dos módulos assim que o launcher abre.
- Navegação continua com feedback visual e agora aproveita o RSC pré-carregado, reduzindo o atraso no primeiro toque.
- Supabase: removido o perfil Dayan antigo/vazio `6f8993b9-875a-486f-9cc0-79be8b90a599`; o perfil atual `a8d93725-90e7-48bc-b3a1-ec9bab423aa4` permanece com username `dayan` e as 3 atividades existentes.

**Commits:** `c0660c5cf89c512644a3e2bf5019a20a4ac8885e`, `b586cbfc0cf698d44090a053cb2d81f081574d3e`.

**Próximo passo:** testar no celular da Anna após o deploy da Vercel. Se ainda houver vários segundos, medir o tempo da renderização de `/atividades` e investigar as quatro queries paralelas/Cold Start da Vercel-Supabase, em vez de adicionar mais cliques ou animações.

---

## 2026-08-28 — ChatGPT

**Tarefa:** Implementar edição completa de tarefas no módulo Atividades.

**Alterações:**
- `components/app/AtividadesV2Client.tsx` foi atualizado com editor completo de tarefa existente.
- Botão de lápis `✎` disponível nas tarefas de Hoje e na Semana, em PC e celular.
- Editor permite alterar: nome, responsável, tipo Normal/Flex, condição da Flex, recorrência e dias da semana.
- A edição usa `update` pelo ID da atividade, portanto não cria tarefa duplicada.
- Para tarefas não diárias, é possível selecionar múltiplos dias da semana.
- Flex continua exigindo condição e preserva a regra de validação.
- Adicionado botão de ditado por voz no campo de tarefa, usando SpeechRecognition/WebkitSpeechRecognition quando disponível no navegador.
- O mesmo botão de ditado foi colocado na criação de nova tarefa.
- Salvamento mostra estado `Salvando…` e valida campos obrigatórios.
- Exclusão continua desativando a atividade para preservar histórico.

**Commit:** `f0ec2ae6ba1bbb8566b625fea636c2fa9a293fda`.

---

## 2026-08-28 — ChatGPT

**Tarefa:** Implementar lista de compras com arquivamento e tarefa FLEX com validação.

**Banco/Supabase:**
- Migration `add_flex_activity_validation` adicionou `activities.tipo` (`normal`/`flex`), `activities.condicao`, `activity_completions.validacao_resultado` e `activity_completions.verificado_em`.
- Lista de compras: itens pendentes na aba Hoje, arquivamento como comprado e área de Arquivados.
- Flex: condição verdadeira contabiliza como atividade; condição falsa registra a verificação, mas não conta.

---

## 2026-08-28 — ChatGPT

**Tarefa:** Corrigir erro ao criar novo usuário no módulo Usuários.

**Alterações:**
- Adicionado campo visível Nome de usuário no cadastro.
- Backend aceita username explícito ou gera um a partir do nome.
- Login por username ou e-mail continua sendo suportado.

---

## 2026-08-28 — ChatGPT

**Tarefa:** Melhorar a tipografia do app para uma aparência mais premium/fintech.

**Alterações:**
- `app/layout.tsx`: fonte Inter.
- `app/globals.css`: Inter como fonte global.

---

## 2026-08-28 — ChatGPT

**Tarefa:** Corrigir duplicidade de membro na lista "Atribuir a".

**Alteração:** `getMembrosDaCasa()` deduplica perfis com mesmo nome e prioriza o mais recente.

**Commit:** `800525a5fc02660ed1ca8568eb7a072a0dbd81c1`.

---

## 2026-08-28 — ChatGPT

**Tarefa:** Corrigir feedback visual dos botões de módulos e reduzir a sensação de atraso na navegação.

**Alterações:** hover no PC, pressionamento no PC/celular, foco de teclado e spinner de navegação.

---

## 2026-08-28 — ChatGPT

**Tarefa:** Implantação do protocolo de colaboração Claude ↔ ChatGPT.

**Alterações:**
- Atualizado `AGENTS.md` com protocolo obrigatório de handoff.
- Criado `AI_HANDOFF.md` como registro compartilhado.
