import "server-only";
import { inputSchema, TOOLS } from "./tools";

/** OpenAPI 3.1-beschrijving van de REST-API, gemaakt uit hetzelfde register als de MCP. */
export function openApi(baseUrl: string) {
  const paths: Record<string, unknown> = {};
  for (const t of TOOLS) {
    paths[`/api/v1/${t.name}`] = {
      post: {
        operationId: t.name,
        summary: t.description.split(". ")[0],
        description: t.description + (t.adminOnly ? " Alleen voor beheerders van Homebase." : ""),
        tags: [t.adminOnly ? "Beheer" : t.write ? "Wijzigen" : "Lezen"],
        requestBody: { required: false, content: { "application/json": { schema: inputSchema(t) } } },
        responses: {
          "200": { description: "Gelukt", content: { "application/json": { schema: { type: "object", properties: { data: {} } } } } },
          "400": { description: "Ongeldige invoer", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          "401": { description: "Geen geldige API-sleutel" },
          "403": { description: "Geen rechten", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          "404": { description: "Onbekende tool" },
        },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Homebase API",
      version: "1.0.0",
      description:
        "Alles wat een gebruiker in Homebase kan. Elk verzoek handelt namens de eigenaar van de API-sleutel, met diens rechten. " +
        "Maak een sleutel in Homebase (je naam linksonder → API-sleutels). Dezelfde acties zijn er als MCP-tools op /api/mcp.",
    },
    servers: [{ url: baseUrl }],
    security: [{ bearer: [] }],
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "hb_…" } },
      schemas: { Error: { type: "object", properties: { error: { type: "string" } }, required: ["error"] } },
    },
    paths,
  };
}
