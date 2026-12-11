// GET /api/contas/pendentes/openapi — descrição pública (sem segredo e sem dados) do endpoint
// de contas pendentes, para o Muse montar o conector personalizado a partir dela.

import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export function GET(req: NextRequest) {
  const base = (process.env.APP_URL || req.nextUrl.origin).replace(/\/+$/, "");
  const spec = {
    openapi: "3.0.3",
    info: {
      title: "Home Care - Contas a pagar",
      version: "1.0.0",
      description:
        "Lista as contas a pagar pendentes do dono do app para lembretes de vencimento, com o código de " +
        "pagamento (Pix copia e cola e linha digitável), e marca uma conta como paga quando o dono avisa " +
        "que pagou. Não traz dados bancários. O pagamento em si é feito pelo dono no banco.",
    },
    servers: [{ url: base }],
    components: {
      securitySchemes: { chave: { type: "http", scheme: "bearer" } },
      schemas: {
        Conta: {
          type: "object",
          properties: {
            id: { type: "string" },
            descricao: { type: "string", example: "Energia" },
            valor: { type: "number", description: "Em reais. Estimado quando status = aguardando_fatura." },
            data_vencimento: { type: "string", format: "date" },
            dias_para_vencer: { type: "integer", description: "0 = vence hoje; negativo = vencida há N dias." },
            status: {
              type: "string",
              enum: ["pendente", "vencida", "aguardando_fatura"],
              description: "aguardando_fatura: conta fixa cuja fatura ainda não chegou por e-mail.",
            },
            pix_copia_cola: {
              type: "string",
              nullable: true,
              description: "Pix copia e cola. Mandar sozinho numa mensagem para o dono copiar.",
            },
            linha_digitavel: {
              type: "string",
              nullable: true,
              description: "Linha digitável do boleto (só dígitos). Mandar sozinha numa mensagem.",
            },
            link_pagamento: { type: "string", description: "Abre a tela A Pagar do app (exige login)." },
            atualizado_em: { type: "string", format: "date-time" },
          },
        },
      },
    },
    security: [{ chave: [] }],
    paths: {
      "/api/contas/pendentes": {
        get: {
          operationId: "listarContasPendentes",
          summary: "Contas a pagar pendentes, da mais próxima para a mais distante.",
          parameters: [
            {
              name: "dias",
              in: "query",
              required: false,
              schema: { type: "integer", minimum: 0, maximum: 60 },
              description: "Só as que vencem até hoje + dias, mais as vencidas. Sem ele, todas as pendentes.",
            },
          ],
          responses: {
            "200": {
              description: "Lista de contas.",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      hoje: { type: "string", format: "date", description: "Data de hoje em São Paulo." },
                      contas: { type: "array", items: { $ref: "#/components/schemas/Conta" } },
                      total: { type: "number" },
                      gerado_em: { type: "string", format: "date-time" },
                    },
                  },
                },
              },
            },
            "401": { description: "Chave ausente ou errada." },
          },
        },
      },
      "/api/contas/pendentes/pagar": {
        post: {
          operationId: "marcarContaComoPaga",
          summary: "Marca uma conta como paga quando o dono avisa que pagou. Só muda o status no app.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["id"],
                  properties: {
                    id: { type: "string", description: "id da conta, vindo de listarContasPendentes." },
                    data_pagamento: {
                      type: "string",
                      format: "date",
                      description: "Data em que pagou (AAAA-MM-DD). Padrão: hoje em São Paulo.",
                    },
                  },
                },
              },
            },
          },
          responses: {
            "200": { description: "Conta marcada como paga (ou já estava)." },
            "400": { description: "id ou data inválidos." },
            "401": { description: "Chave ausente ou errada." },
            "404": { description: "Conta não encontrada." },
            "409": { description: "A conta não está pendente (por exemplo, cancelada)." },
          },
        },
      },
    },
  };
  return NextResponse.json(spec, { headers: { "Cache-Control": "public, max-age=3600" } });
}
