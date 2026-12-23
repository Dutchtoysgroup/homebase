import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, files, importJobs } from "@/db/schema";
import { AccessError, getPageAccess, getSpaceAccess, listColleagues, type CurrentUser } from "./access";
import { addComment } from "./comments";
import { createDatabase, createRow, saveSchema, updateRow } from "./databases";
import type { DbSchema } from "./db-model";
import { buildImport, MondayFormatError, parseMondayExport, planColumns, type ColumnPlan, type ImportRow, type MondayBoard } from "./monday-import-model";
import { can } from "./permissions";
import { MAX_UPLOAD_BYTES, storage } from "./storage";
import { readXlsx, readZip, ZipError } from "./xlsx";
import { notesFromImport } from "./board-checklist-model";
import { createChecklistForImport } from "./board-checklist";

/**
 * Import uit Monday (plan 6.3, R3): een Excel-export van een bord wordt een bord in Homebase, met groepen, kolommen,
 * items, subitems, bijlagen en (als ze in de export staan) updates. Loopt op de achtergrond als importtaak, net als
 * de import uit Notion; de voortgang staat in Instellingen › Importeren.
 *
 * Bijlagen: Monday zet in de export links naar zijn eigen opslag. Die werken na het opzeggen niet meer, dus we halen
 * ze op en zetten ze in Homebase. Lukt dat niet (de link vraagt om in te loggen), dan pakt de import ze uit een zip
 * die je erbij uploadt (de bestanden van het bord, uit Monday gedownload), en anders blijft de link staan en meldt
 * het log welke bestanden je met de hand moet overzetten.
 */

const MAX_EXCEL = 30 * 1024 * 1024;
const MAX_ZIP = 300 * 1024 * 1024;
const MAX_ITEMS = 5000;

export class MondayImportError extends AccessError {}

function readBoard(excel: Buffer): MondayBoard {
  if (excel.length > MAX_EXCEL) throw new MondayImportError("Het Excel-bestand is groter dan 30 MB.");
  try {
    const board = parseMondayExport(readXlsx(excel));
    if (!board.items.length) throw new MondayImportError("Er staan geen items in deze export.");
    if (board.items.length > MAX_ITEMS) throw new MondayImportError(`Deze export heeft meer dan ${MAX_ITEMS} items. Splits het bord op.`);
    return board;
  } catch (e) {
    if (e instanceof MondayFormatError || e instanceof ZipError) throw new MondayImportError(e.message);
    throw e;
  }
}

/** Wat er in de export staat en welke soort we per kolom voorstellen, om te laten zien vóór het importeren. */
export async function previewMondayImport(user: CurrentUser, excel: Buffer) {
  if (!user.active) throw new AccessError("Je account staat uit.");
  const board = readBoard(excel);
  const { columns, subColumns } = planColumns(board);
  const people = await listColleagues();
  const plan = buildImport(board, columns, subColumns, people);
  return {
    title: board.title.slice(0, 200),
    groups: board.groups.length,
    items: board.items.length,
    subitems: board.items.reduce((n, i) => n + i.subitems.length, 0),
    updates: board.updates.length,
    files: plan.rows.reduce((n, r) => n + Object.values(r.files).flat().length + r.subitems.reduce((m, s) => m + Object.values(s.files).flat().length, 0), 0),
    columns,
    subColumns,
    unknownPeople: plan.unknownPeople.slice(0, 50),
  };
}

/** Alleen links naar Monday-opslag ophalen, zodat een export geen willekeurige adressen kan laten opvragen. */
export function isMondayFileUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  const h = u.hostname.toLowerCase();
  return h === "monday.com" || h.endsWith(".monday.com") || (h.endsWith(".amazonaws.com") && h.includes("monday"));
}

/** De bestandsnaam uit een link. */
export function fileNameOf(raw: string): string {
  try {
    const last = new URL(raw).pathname.split("/").filter(Boolean).at(-1) ?? "bestand";
    return decodeURIComponent(last).slice(0, 255) || "bestand";
  } catch {
    return "bestand";
  }
}

type Fetched = { data: Buffer; contentType: string } | null;

/** Een bijlage ophalen, met redirects alleen binnen Monday-opslag. Geen bestand (een inlogpagina) = null. */
async function fetchAttachment(url: string, fetchImpl: typeof fetch): Promise<Fetched> {
  let next = url;
  for (let hop = 0; hop < 4; hop++) {
    if (!isMondayFileUrl(next)) return null;
    const res = await fetchImpl(next, { redirect: "manual", signal: AbortSignal.timeout(30_000) }).catch(() => null);
    if (!res) return null;
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return null;
      next = new URL(loc, next).toString();
      continue;
    }
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") ?? "application/octet-stream").split(";")[0]!.trim();
    if (type === "text/html") return null;
    const length = Number(res.headers.get("content-length") ?? 0);
    if (length > MAX_UPLOAD_BYTES) return null;
    const data = Buffer.from(await res.arrayBuffer());
    if (!data.length || data.length > MAX_UPLOAD_BYTES) return null;
    return { data, contentType: type };
  }
  return null;
}

const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  mp4: "video/mp4", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain", csv: "text/csv", zip: "application/zip",
};
const typeOf = (name: string) => CONTENT_TYPES[name.split(".").at(-1)?.toLowerCase() ?? ""] ?? "application/octet-stream";

export interface MondayImportInput {
  excel: Buffer;
  /** De bijlagen van het bord als zip (optioneel). */
  attachments?: Buffer | null;
  targetSpaceId: string;
  /** Onder deze pagina, anders bovenaan in de ruimte. */
  parentId?: string | null;
  title?: string;
  /** De gekozen soorten (anders het voorstel). */
  columns?: ColumnPlan[];
  subColumns?: ColumnPlan[];
}

export async function startMondayImport(actor: CurrentUser, input: MondayImportInput, deps: { fetchImpl?: typeof fetch } = {}): Promise<{ jobId: string; done: Promise<void> }> {
  if (!actor.active) throw new AccessError("Je account staat uit.");
  const { space, level } = await getSpaceAccess(actor, input.targetSpaceId);
  if (!can.edit(level)) throw new AccessError("Je kunt alleen importeren in je eigen privé-ruimte of een team waar je mag bewerken.");
  if (input.parentId) {
    const parent = await getPageAccess(actor, input.parentId);
    if (parent.space.id !== space.id || !can.edit(parent.level)) throw new AccessError("Je mag onder deze pagina niets maken.");
  }
  const board = readBoard(input.excel);
  if (input.attachments && input.attachments.length > MAX_ZIP) throw new MondayImportError("De zip met bijlagen is groter dan 300 MB.");
  let zip: Map<string, Buffer> | null = null;
  if (input.attachments?.length) {
    try {
      zip = new Map([...readZip(input.attachments, { maxTotal: MAX_ZIP * 3 })].map(([name, data]) => [name.split("/").at(-1)!.toLowerCase(), data]));
    } catch (e) {
      throw new MondayImportError(e instanceof ZipError ? e.message : "De zip met bijlagen kon niet gelezen worden.");
    }
  }
  const suggested = planColumns(board);
  // Alleen soorten kiezen voor kolommen die echt in de export staan.
  const pick = (chosen: ColumnPlan[] | undefined, base: ColumnPlan[]) => base.map((c) => ({ ...c, type: chosen?.find((x) => x.index === c.index)?.type ?? c.type }));
  const columns = pick(input.columns, suggested.columns);
  const subColumns = pick(input.subColumns, suggested.subColumns);
  const title = (input.title?.trim() || board.title).slice(0, 200);

  const [job] = await db.insert(importJobs).values({ actorId: actor.id, source: `Monday: ${title}`.slice(0, 500), targetSpaceId: space.id }).returning({ id: importJobs.id });
  await db.insert(auditLog).values({ actorId: actor.id, action: "monday.import", spaceId: space.id, subjectUserId: space.ownerId, details: { title, job: job.id, items: board.items.length } });

  const lines: string[] = [];
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  const flush = async () => {
    flushTimer = null;
    if (!lines.length) return;
    await db.update(importJobs).set({ log: sql`${importJobs.log} || ${JSON.stringify(lines.splice(0))}::jsonb` }).where(eq(importJobs.id, job.id));
  };
  const log = (line: string) => {
    lines.push(line);
    flushTimer ??= setTimeout(() => void flush(), 1000);
  };

  const done = (async () => {
    const stats = { items: 0, subitems: 0, bestanden: 0, links: 0, updates: 0 };
    let databaseId: string | null = null;
    try {
      log(`Import van "${title}" gestart: ${board.items.length} ${board.items.length === 1 ? "item" : "items"} in ${board.groups.length} ${board.groups.length === 1 ? "groep" : "groepen"}.`);
      const people = await listColleagues();
      const plan = buildImport(board, columns, subColumns, people);
      const page = await createDatabase(actor, input.parentId ? { parentId: input.parentId } : { spaceId: space.id }, { title });
      databaseId = page.id;
      const schema: DbSchema = {
        ...plan.schema,
        properties: plan.schema.properties.map((p) => (p.id === plan.subitemProperty ? { ...p, relation: { databaseId: page.id } } : p)),
      };
      await saveSchema(actor, page.id, schema);
      if (plan.unknownPeople.length) log(`Niet gevonden als collega (staan niet in de personenkolom): ${plan.unknownPeople.join(", ")}.`);
      for (const [name, n] of Object.entries(plan.skipped)) log(`Kolom ${name}: ${n} waarde(n) pasten niet en zijn leeg gelaten.`);

      const missing: string[] = [];
      const storeFiles = async (rowId: string, row: ImportRow) => {
        const patch: Record<string, string[]> = {};
        for (const [propId, urls] of Object.entries(row.files)) {
          const refs: string[] = [];
          for (const url of urls) {
            const name = fileNameOf(url);
            const fromZip = zip?.get(name.toLowerCase());
            const got: Fetched = fromZip ? { data: fromZip, contentType: typeOf(name) } : await fetchAttachment(url, deps.fetchImpl ?? fetch);
            if (got && got.data.length <= MAX_UPLOAD_BYTES) {
              const key = await storage.put(got.data, got.contentType);
              const [f] = await db.insert(files).values({ pageId: rowId, name, contentType: got.contentType, size: got.data.length, storageKey: key, uploadedBy: actor.id }).returning({ id: files.id });
              refs.push(`${f.id}/${name}`);
              stats.bestanden++;
            } else {
              refs.push(url);
              missing.push(`${row.title}: ${name}`);
              stats.links++;
            }
          }
          if (refs.length) patch[propId] = refs;
        }
        if (Object.keys(patch).length) await updateRow(actor, rowId, { props: patch });
      };

      const rowIds: string[] = [];
      for (const [i, row] of plan.rows.entries()) {
        const created = await createRow(actor, page.id, { title: row.title, props: row.props }, undefined, { quiet: true });
        rowIds.push(created.id);
        stats.items++;
        await storeFiles(created.id, row);
        for (const sub of row.subitems) {
          const s = await createRow(
            actor,
            page.id,
            { title: sub.title, props: { ...sub.props, [plan.groupProperty]: row.props[plan.groupProperty] ?? null, [plan.subitemProperty!]: [created.id] } },
            undefined,
            { quiet: true },
          );
          stats.subitems++;
          await storeFiles(s.id, sub);
        }
        if ((i + 1) % 25 === 0) log(`${i + 1} van ${plan.rows.length} items gedaan.`);
      }

      // Updates bij hun item: op het Monday-id als dat in de export staat, anders op naam.
      if (board.updates.length) {
        const idCol = board.headers.findIndex((h) => /^(item id|pulse id)$/i.test(h));
        const byMondayId = new Map<string, string>();
        const byName = new Map<string, string>();
        board.items.forEach((item, i) => {
          if (idCol >= 0 && item.cells[idCol] !== null && item.cells[idCol] !== undefined) byMondayId.set(String(item.cells[idCol]).trim(), rowIds[i]!);
          if (!byName.has(item.name.toLowerCase())) byName.set(item.name.toLowerCase(), rowIds[i]!);
        });
        // Oudste eerst, zodat de volgorde in Homebase klopt.
        for (const u of [...board.updates].reverse()) {
          const rowId = (u.itemId && byMondayId.get(u.itemId)) || byName.get(u.itemName.toLowerCase());
          if (!rowId) continue;
          const head = [u.author || "Onbekend", u.date].filter(Boolean).join(", ");
          await addComment(actor, rowId, { body: `Uit Monday (${head}):\n${u.text}`.slice(0, 10_000) }, { notify: false });
          stats.updates++;
        }
      }

      if (missing.length) {
        log(`${missing.length} bijlage(n) konden niet worden opgehaald (Monday vraagt om in te loggen). De link staat op het item; download ze in Monday en zet ze erbij, of importeer opnieuw met een zip van de bijlagen:`);
        for (const m of missing.slice(0, 100)) log(`- ${m}`);
      }
      log("Niet meegenomen: automatiseringen, rechten, weergaven en het activiteitenlog (die staan niet in de export).");
      await createChecklistForImport(
        actor.id,
        page.id,
        notesFromImport({ unknownPeople: plan.unknownPeople, skipped: plan.skipped, missingFiles: missing }),
      );
      log("Import klaar. Op het bord staat een overstapchecklist met wat je nog opnieuw opzet.");
      if (flushTimer) clearTimeout(flushTimer);
      await flush();
      await db.update(importJobs).set({ status: "klaar", rootPageId: page.id, stats, finishedAt: new Date() }).where(eq(importJobs.id, job.id));
    } catch (e) {
      const message = e instanceof AccessError ? e.message : "Er ging iets onverwachts mis tijdens de import.";
      if (!(e instanceof AccessError)) console.error("Monday-import mislukt", e);
      log(`Gestopt: ${message}${databaseId ? " Wat al geïmporteerd was, staat in het bord." : ""}`);
      if (flushTimer) clearTimeout(flushTimer);
      await flush();
      await db.update(importJobs).set({ status: "mislukt", error: message, rootPageId: databaseId, stats, finishedAt: new Date() }).where(eq(importJobs.id, job.id));
    }
  })();

  return { jobId: job.id, done };
}
