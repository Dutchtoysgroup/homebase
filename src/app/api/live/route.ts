import { routeUser } from "@/lib/session";
import { batchDatabaseAccess } from "@/lib/access";
import { placementChannel, subscribeDatabases } from "@/lib/live";

export const dynamic = "force-dynamic";

const MAX_DATABASES = 30;
const HEARTBEAT_MS = 25_000;
/** Na een half uur sluiten we zelf; de browser maakt meteen een nieuwe verbinding, met een verse rechtencontrole. */
const MAX_OPEN_MS = 30 * 60_000;
/** Een reeks wijzigingen (bijvoorbeeld 50 rijen tegelijk) wordt één seintje per database. */
const COALESCE_MS = 250;

/**
 * Live seintjes voor open borden en databases (R5): `GET /api/live?db=<id>&db=<id>` geeft een event-stream met
 * `event: change` en als data het id van de database die veranderde. Het scherm haalt daarna zelf de wijzigingen op.
 * Databases waar je niet (meer) bij mag, worden overgeslagen.
 */
export async function GET(req: Request) {
  const user = await routeUser(req);
  if (!user) return Response.json({ error: "Log opnieuw in." }, { status: 401 });

  const ids = new URL(req.url).searchParams.getAll("db")
    .filter(id => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))
    .map(id => id.toLowerCase());
  const asked = [...new Set(ids)].slice(0, MAX_DATABASES);
  // Eén rechtencontrole voor alle ingesloten borden, ook binnen afgeschermde groepen.
  const access = await batchDatabaseAccess(user, asked);
  const allowed = asked.filter(id => access.has(id));
  if (!allowed.length) return Response.json({ error: "Niets om te volgen." }, { status: 404 });

  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (text: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          cleanup();
        }
      };
      const placements = new Map(allowed.map(id => [placementChannel(id), id]));
      const pending = new Set<string>();
      let flush: ReturnType<typeof setTimeout> | null = null;
      const onChange = (id: string) => {
        pending.add(id);
        flush ??= setTimeout(() => {
          flush = null;
          for (const p of pending) {
            const boardId = placements.get(p);
            if (boardId) send(`event: placements\ndata: ${boardId}\n\n`);
            else send(`event: change\ndata: ${p}\n\n`);
          }
          pending.clear();
        }, COALESCE_MS);
      };
      let off = () => {};
      const heartbeat = setInterval(() => send(": ping\n\n"), HEARTBEAT_MS);
      const maxOpen = setTimeout(() => cleanup(), MAX_OPEN_MS);
      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        clearTimeout(maxOpen);
        if (flush) clearTimeout(flush);
        off();
        try {
          controller.close();
        } catch {
          // al dicht
        }
      };
      req.signal.addEventListener("abort", () => cleanup());
      try {
        off = await subscribeDatabases([...allowed, ...placements.keys()], onChange);
      } catch {
        send("event: unavailable\ndata: \n\n");
        cleanup();
        return;
      }
      if (closed) off();
      // `retry`: na een verbroken verbinding na 5 seconden opnieuw proberen.
      send(`retry: 5000\nevent: ready\ndata: ${allowed.join(",")}\n\n`);
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
