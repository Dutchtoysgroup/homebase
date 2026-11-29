import { mcpHandlers } from "@/lib/api/mcp-route";

export const dynamic = "force-dynamic";

// De connector-URL om in Claude toe te voegen: https://homebase.dashboard-exit.com/mcp
const h = mcpHandlers("/mcp");
export const POST = h.POST;
export const GET = h.GET;
export const DELETE = h.DELETE;
export const OPTIONS = h.OPTIONS;
