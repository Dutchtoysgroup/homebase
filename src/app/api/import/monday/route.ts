import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { AccessError, getUser } from "@/lib/access";
import { IMPORT_TYPES, type ColumnPlan } from "@/lib/monday-import-model";
import { previewMondayImport, startMondayImport } from "@/lib/monday-import";

/**
 * Import uit Monday (R3). Formulier met `excel` (de export van het bord) en `stap`:
 * - `voorbeeld`: wat erin staat en welke soort we per kolom voorstellen;
 * - `start`: importeren, met `targetSpaceId`, eventueel `title`, `columns` en `subColumns` (JSON met de gekozen
 *   soorten) en `attachments` (zip met de bijlagen). Geeft het id van de importtaak terug.
 * Een route in plaats van een serveractie, omdat een export met bijlagen groter kan zijn dan de limiet van een actie.
 */
const columnsSchema = z.array(z.object({ index: z.number().int().min(0).max(500), type: z.enum(IMPORT_TYPES as [string, ...string[]]) })).max(500);

function columns(raw: FormDataEntryValue | null): ColumnPlan[] | undefined {
  if (typeof raw !== "string" || !raw) return undefined;
  const parsed = columnsSchema.safeParse(JSON.parse(raw));
  return parsed.success ? (parsed.data.map((c) => ({ ...c, name: "", samples: [] })) as ColumnPlan[]) : undefined;
}

export async function POST(req: Request) {
  const session = await auth();
  const user = session?.user?.id ? await getUser(session.user.id) : undefined;
  if (!user?.active) return NextResponse.json({ error: "Log opnieuw in." }, { status: 401 });
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Het bestand kwam niet goed aan. Probeer het opnieuw." }, { status: 400 });
  }
  const excel = form.get("excel");
  if (!(excel instanceof File) || !excel.size) return NextResponse.json({ error: "Kies de Excel-export van het bord." }, { status: 400 });
  const buf = Buffer.from(await excel.arrayBuffer());
  try {
    if (form.get("stap") === "voorbeeld") return NextResponse.json(await previewMondayImport(user, buf));
    const target = String(form.get("targetSpaceId") ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(target)) return NextResponse.json({ error: "Kies waar het bord moet komen." }, { status: 400 });
    const zip = form.get("attachments");
    const { jobId } = await startMondayImport(user, {
      excel: buf,
      attachments: zip instanceof File && zip.size ? Buffer.from(await zip.arrayBuffer()) : null,
      targetSpaceId: target,
      title: String(form.get("title") ?? "").slice(0, 200),
      columns: columns(form.get("columns")),
      subColumns: columns(form.get("subColumns")),
    });
    return NextResponse.json({ jobId });
  } catch (e) {
    if (e instanceof AccessError) return NextResponse.json({ error: e.message }, { status: 400 });
    if (e instanceof SyntaxError) return NextResponse.json({ error: "De kolomkeuze kwam niet goed aan." }, { status: 400 });
    throw e;
  }
}
