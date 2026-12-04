import "server-only";
import { t } from "./teksten";
import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { files, importJobs, pages, spaces } from "@/db/schema";
import { can } from "./permissions";
import { AccessError, getPageAccess, requirePageLevel, type CurrentUser } from "./access";
import { MAX_UPLOAD_BYTES, storage } from "./storage";

/** Bestandstypes die de browser direct mag tonen. Al het andere (ook SVG en HTML) wordt een download. */
const INLINE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "application/pdf",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
]);

/**
 * Een bestand bij een pagina opslaan. `forComment`: een bijlage bij een update; dan is "Kan reageren" genoeg (het
 * bestand komt niet in de pagina zelf, alleen in de update).
 */
export async function saveUpload(user: CurrentUser, pageId: string, file: File, opts: { forComment?: boolean } = {}) {
  const access = await requirePageLevel(user, pageId, opts.forComment ? can.comment : can.edit);
  if (access.page.deletedAt) throw new AccessError("Deze pagina staat in de prullenbak.");
  if (file.size > MAX_UPLOAD_BYTES) throw new AccessError(t("bestanden.teGroot"));
  if (file.size === 0) throw new AccessError("Dit bestand is leeg.");
  const contentType = file.type || "application/octet-stream";
  const key = await storage.put(Buffer.from(await file.arrayBuffer()), contentType);
  const [row] = await db
    .insert(files)
    .values({ pageId, name: file.name.slice(0, 255) || "bestand", contentType, size: file.size, storageKey: key, uploadedBy: user.id })
    .returning({ id: files.id });
  return { id: row.id, url: `/api/files/${row.id}` };
}

/** Het bestand (zonder inhoud), als je de pagina mag lezen waar het bij hoort. */
export async function uploadMeta(user: CurrentUser, fileId: string) {
  const row = await db.query.files.findFirst({ where: eq(files.id, fileId) });
  if (!row) throw new AccessError("Dit bestand bestaat niet.");
  await getPageAccess(user, row.pageId);
  return { row, inline: INLINE_TYPES.has(row.contentType) };
}

export async function readUpload(user: CurrentUser, fileId: string) {
  const meta = await uploadMeta(user, fileId);
  return { ...meta, data: await storage.get(meta.row.storageKey) };
}

/** Inhoud van een bestand waarvan de rechten al zijn gecontroleerd (uploadMeta). */
export const readStored = (storageKey: string) => storage.get(storageKey);

/**
 * Ruimt pagina's op die langer dan 30 dagen in de prullenbak staan, met hun subpagina's en bestanden.
 * Een verlopen pagina waaronder nog een niet-verwijderde pagina hangt, blijft staan: definitief
 * verwijderen zou die levende pagina meenemen (en de database weigert het, wat vroeger de hele
 * prullenbak liet vastlopen).
 */
export async function purgeExpiredTrash() {
  const rows = await db.execute<{ id: string }>(sql`
    WITH RECURSIVE expired AS (
      SELECT id FROM pages WHERE deleted_at < now() - interval '30 days'
    ),
    tree AS (
      SELECT e.id AS root, e.id AS id FROM expired e
      UNION ALL
      SELECT t.root, p.id FROM pages p JOIN tree t ON p.parent_id = t.id
    ),
    blocked AS (
      SELECT DISTINCT t.root FROM tree t JOIN pages p ON p.id = t.id WHERE p.deleted_at IS NULL
    )
    SELECT DISTINCT t.id FROM tree t WHERE t.root NOT IN (SELECT root FROM blocked)`);
  if (rows.length) {
    const ids = rows.map((p) => p.id);
    const keys = await db.select({ key: files.storageKey }).from(files).where(inArray(files.pageId, ids));
    await db.delete(pages).where(inArray(pages.id, ids));
    // Een gedupliceerde pagina deelt het opgeslagen bestand met het origineel: alleen weghalen als niemand het meer gebruikt.
    const unique = [...new Set(keys.map((k) => k.key))];
    const stillUsed = unique.length
      ? new Set((await db.select({ key: files.storageKey }).from(files).where(inArray(files.storageKey, unique))).map((r) => r.key))
      : new Set<string>();
    for (const key of unique) if (!stillUsed.has(key)) await storage.remove(key).catch(() => {});
  }
  // Teamruimtes die al 30 dagen in de prullenbak staan en geen pagina's meer hebben, gaan nu ook definitief weg.
  await db.execute(sql`
    DELETE FROM ${spaces} s
    WHERE s.deleted_at < now() - interval '30 days'
      AND NOT EXISTS (SELECT 1 FROM ${pages} p WHERE p.space_id = s.id)
      AND NOT EXISTS (SELECT 1 FROM ${importJobs} j WHERE j.target_space_id = s.id)`);
}
