# Muse: lembretes de vencimento das contas

O Muse consulta as contas pendentes do app por um conector personalizado e manda o lembrete na conversa com ele. O app nunca paga nada; o Muse só lê.

## O que o app oferece
- `GET /api/contas/pendentes` com `Authorization: Bearer <CONTAS_API_KEY_MUSE>`.
- `?dias=N` (0 a 60): só o que vence até hoje + N dias, mais as vencidas.
- Cada conta traz `descricao`, `valor`, `data_vencimento`, `dias_para_vencer`, `status` (pendente, vencida, aguardando_fatura) e `link_pagamento` (abre A Pagar, pede login). Sem Pix nem código de barras.
- Descrição OpenAPI pública (sem dados): `/api/contas/pendentes/openapi`.
- O agendador diário da Vercel já cria as contas fixas do mês atual e, a partir do dia 24, as do mês seguinte, então a do dia 3 aparece na última semana do mês anterior.

## Passos (feitos pelo dono)
1. Vercel > Settings > Environment Variables: confirmar `CONTAS_API_KEY_MUSE` (gerar com o comando do README se não existir) e fazer Redeploy.
2. No Muse, pedir: "Crie um conector personalizado para o meu app Home Care. A descrição da API está em <APP>/api/contas/pendentes/openapi. A chave vai no cabeçalho Authorization: Bearer." Quando ele pedir a chave, colar o valor de `CONTAS_API_KEY_MUSE`. Deixar a permissão como "perguntar" até conferir o que ele montou.
3. Testar: "Quais contas eu tenho para pagar nos próximos 7 dias?"
4. Criar a rotina: "Todo dia às 8h, consulte o conector Home Care com dias=3 e me avise das contas que vencem em até 3 dias ou estão vencidas, com nome, valor e data. Se não houver nenhuma, não mande nada."

## Cortar o acesso
Trocar `CONTAS_API_KEY_MUSE` na Vercel e fazer Redeploy. Apagar o conector no Muse.
