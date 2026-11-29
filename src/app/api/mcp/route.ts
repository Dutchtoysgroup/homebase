import { mcpHandlers } from "@/lib/api/mcp-route";

export const dynamic = "force-dynamic";

const h = mcpHandlers("/api/mcp");
export const POST = h.POST;
export const GET = h.GET;
export const DELETE = h.DELETE;
export const OPTIONS = h.OPTIONS;
