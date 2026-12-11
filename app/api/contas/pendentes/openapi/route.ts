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
        "Somente leitura. Lista as contas a pagar pendentes do dono do app para lembretes de vencimento. " +
        "Não traz Pix, código de barras nem dados bancários. O pagamento é feito pelo próprio dono no app.",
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
    },
  };
  return NextResponse.json(spec, { headers: { "Cache-Control": "public, max-age=3600" } });
}
