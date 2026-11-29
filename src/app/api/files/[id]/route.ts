import { auth } from "@/auth";
import { AccessError, getUser } from "@/lib/access";
import { readStored, uploadMeta } from "@/lib/files";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  const user = session?.user?.id ? await getUser(session.user.id) : undefined;
  if (!user?.active) return new Response("Log opnieuw in.", { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Niet gevonden", { status: 404 });
  try {
    // Een bestand verandert nooit (een nieuwe upload krijgt een nieuw id). Rechten altijd controleren, maar heeft de
    // browser hem al, dan alleen "niet gewijzigd" terugsturen in plaats van het hele bestand.
    const { row, inline } = await uploadMeta(user, id);
    const etag = `"${row.id}"`;
    if (req.headers.get("if-none-match") === etag) {
      return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": "private, max-age=3600" } });
    }
    const data = await readStored(row.storageKey);
    const name = encodeURIComponent(row.name);
    return new Response(new Uint8Array(data), {
      headers: {
        ETag: etag,
        "Content-Type": inline ? row.contentType : "application/octet-stream",
        "Content-Length": String(data.byteLength),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        // PDF's tonen in de ingebouwde viewer van de browser; die werkt niet in een sandbox.
        ...(row.contentType === "application/pdf" ? {} : { "Content-Security-Policy": "sandbox; default-src 'none'" }),
      },
    });
  } catch (e) {
    if (e instanceof AccessError) return new Response("Geen toegang", { status: 403 });
    throw e;
  }
}
