import "server-only";
import * as Y from "yjs";
import { and, eq, gt, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { pagePresence, pageVersions, pages, users } from "@/db/schema";
import { can } from "./permissions";
import { AccessError, getPageAccess, getPageAccessCached, requirePageLevel, type CurrentUser, type PageAccess } from "./access";
import { extractText, FRAGMENT, fromBase64, personMentions, toBase64 } from "./yjs-text";
import { compressVersionDoc } from "./doc-codec";

/**
 * Pagina-inhoud als Yjs-document.
 *
 * Waarom Yjs al in versie 1: wijzigingen van twee mensen worden samengevoegd in plaats van overschreven,
 * en in versie 1.1 kan live samen bewerken (Hocuspocus) erop aansluiten zonder dat bestaande pagina's
 * omgezet hoeven te worden. In versie 1 stuurt de browser wijzigingen op en haalt hij elke paar seconden
 * die van anderen op.
 */

const MAX_DOC_BYTES = 10 * 1024 * 1024;
const PRESENCE_WINDOW_SECONDS = 20;
/** Schrijf aanwezigheid pas opnieuw als status verandert of de vorige heartbeat >8s geleden was (blijft ruim binnen 20s). */
const PRESENCE_THROTTLE_SECONDS = 8;

/** Controleert op basis van twee korte statusvectoren (~20 bytes) of de server iets heeft wat de browser mist. */
export function serverHasNewUpdates(serverSv: Buffer | Uint8Array, clientSvB64: string): boolean {
  try {
    const server = Y.decodeStateVector(new Uint8Array(serverSv));
    const client = Y.decodeStateVector(fromBase64(clientSvB64));
    for (const [clientId, clock] of server) {
      if ((client.get(clientId) ?? 0) < clock) return true;
    }
    return false;
  } catch {
    return true;
  }
}

export async function loadDoc(user: CurrentUser, pageId: string): Promise<string | null> {
  await getPageAccessCached(user, pageId);
  const [row] = await db.select({ doc: pages.doc }).from(pages).where(eq(pages.id, pageId));
  return row?.doc ? toBase64(row.doc) : null;
}

/** Haalt het document én of er tekst op de pagina staat in één database-ronde op (zonder de hele searchText te sturen). */
export async function loadDocWithMeta(user: CurrentUser, pageId: string): Promise<{ doc: string | null; hasText: boolean }> {
  await getPageAccessCached(user, pageId);
  const [row] = await db
    .select({ doc: pages.doc, hasText: sql<boolean>`length(btrim(${pages.searchText})) > 0` })
    .from(pages)
    .where(eq(pages.id, pageId));
  return { doc: row?.doc ? toBase64(row.doc) : null, hasText: Boolean(row?.hasText) };
}

/**
 * Een notitie openen in de TickTick-weergave: het document en of je mag bewerken, in één ronde. Dezelfde
 * rechtencontrole als het openen van de pagina zelf.
 */
export async function openNote(user: CurrentUser, pageId: string, withLinks = false) {
  const access = await getPageAccess(user, pageId);
  const [note, links] = await Promise.all([
    noteForRow(access),
    withLinks ? import("./page-links").then((m) => m.linksForPage(user, access)).catch(() => undefined) : undefined,
  ]);
  return { ...note, ...(links && { links }) };
}

/** Alleen voor de rij waarvoor de aanroeper al toegang heeft vastgesteld. */
export async function noteForRow(access: PageAccess) {
  if (access.page.kind !== "row") throw new AccessError("Dit is geen notitie.");
  const [row] = await db.select({ doc: pages.doc }).from(pages).where(eq(pages.id, access.page.id));
  return { state: row?.doc ? toBase64(row.doc) : null, editable: can.edit(access.level) && !access.page.deletedAt };
}

/** Hoogstens eens per zoveel minuten per pagina een versie bewaren (src/lib/versions.ts). */
export const VERSION_EVERY_MINUTES = 10;

/**
 * Voegt een wijziging (Yjs-update) samen met de opgeslagen pagina. Vereist bewerkrechten.
 * Bewaart vlak ervoor de stand van de pagina als versie, als de laatste versie ouder is dan tien minuten (of altijd,
 * met `versionReason`, bijvoorbeeld bij het terugzetten van een oudere versie).
 */
export async function applyDocUpdate(user: CurrentUser, pageId: string, updateB64: string, opts: { versionReason?: string } = {}): Promise<void> {
  const access = await requirePageLevel(user, pageId, can.edit);
  if (access.page.deletedAt) throw new AccessError("Deze pagina staat in de prullenbak.");
  const update = fromBase64(updateB64);
  if (update.byteLength > MAX_DOC_BYTES) throw new AccessError("Deze wijziging is te groot.");

  // Een nieuwe @-vermelding kan alleen in een update zitten die het woord "targetId" bevat; anders niet zoeken.
  const mayMention = Buffer.from(update).includes("targetId");
  let newMentions: string[] = [];
  await db.transaction(async (tx) => {
    // Rij vergrendelen zodat twee gelijktijdige opslagen elkaar niet overschrijven.
    const [row] = await tx.execute<{ doc: Buffer | null; title: string; updated_at: Date | string; updated_by: string | null }>(
      sql`SELECT doc, title, updated_at, updated_by FROM pages WHERE id = ${pageId} FOR UPDATE`,
    );
    const doc = new Y.Doc();
    if (row?.doc) Y.applyUpdate(doc, new Uint8Array(row.doc));
    const before = mayMention ? personMentions(doc) : null;
    // Statusvector én wat er weg is: alleen weghalen (een regel wissen) maakt geen nieuwe tekens, dus aan de
    // statusvector alleen zie je dat niet. Zonder dit ging wissen zonder daarna te typen verloren (#34).
    const snapshotBefore = Y.snapshot(doc);
    // Een pagina zonder tekst (net gemaakt) is het bewaren niet waard; met een reden (terugzetten) altijd wel.
    const worthKeeping = Boolean(opts.versionReason) || extractText(doc).trim().length > 0 || doc.getXmlFragment(FRAGMENT).toString().includes("<image");
    Y.applyUpdate(doc, update);
    const changed = !Y.equalSnapshots(snapshotBefore, Y.snapshot(doc));
    if (!changed && !opts.versionReason) {
      doc.destroy();
      return;
    }
    if (row?.doc && row.doc.byteLength > 0 && worthKeeping) {
      const [recent] = opts.versionReason
        ? []
        : await tx.execute<{ id: string }>(
            sql`SELECT id FROM page_versions WHERE page_id = ${pageId} AND created_at > now() - make_interval(mins => ${VERSION_EVERY_MINUTES}) LIMIT 1`,
          );
      if (!recent) {
        await tx.insert(pageVersions).values({
          pageId,
          doc: compressVersionDoc(row.doc),
          title: row.title ?? "",
          editedBy: row.updated_by,
          editedAt: new Date(row.updated_at),
          reason: opts.versionReason ?? null,
        });
      }
    }
    if (before) newMentions = [...personMentions(doc)].filter((id) => !before.has(id));
    const state = Y.encodeStateAsUpdate(doc);
    if (state.byteLength > MAX_DOC_BYTES) throw new AccessError("Deze pagina is te groot geworden. Verdeel hem over subpagina's.");
    const sv = Buffer.from(Y.encodeStateVector(doc));
    await tx
      .update(pages)
      .set({ doc: Buffer.from(state), docSv: sv, searchText: extractText(doc), updatedAt: new Date(), updatedBy: user.id })
      .where(eq(pages.id, pageId));
    doc.destroy();
  });
  // Melding voor wie je net noemde, als die de pagina kan openen.
  if (newMentions.length) {
    const [{ pageAudience }, { notify }] = await Promise.all([import("./access"), import("./notifications")]);
    const audience = await pageAudience(pageId);
    await notify({ userIds: newMentions.filter((id) => audience.has(id)), actor: user, kind: "mention", pageId });
  }
}

export interface PullResult {
  /** Wijzigingen die de browser nog niet heeft (leeg als er niets nieuws is). */
  update: string | null;
  /** Andere mensen die de pagina nu open hebben. */
  others: { name: string; editing: boolean }[];
  /** Laatste wijziging van de pagina, om bij ongewijzigde polls het doc over te slaan. */
  updatedAt?: string;
}

/**
 * Haalt wijzigingen van anderen op sinds `stateVectorB64`, en meldt dat deze gebruiker de pagina open heeft.
 * Leest `pages.doc` (mogelijk groot / TOAST) alleen als de korte statusvector `doc_sv` aangeeft dat er echt iets nieuws is.
 */
export async function pullDoc(
  user: CurrentUser,
  pageId: string,
  stateVectorB64: string | null,
  editing: boolean,
  knownUpdatedAt?: string | null,
): Promise<PullResult> {
  const access = await getPageAccess(user, pageId);
  const updatedAt = access.page.updatedAt.toISOString();
  const unchanged = Boolean(knownUpdatedAt && stateVectorB64 && knownUpdatedAt === updatedAt);

  const [, others, metaRows] = await Promise.all([
    db
      .insert(pagePresence)
      .values({ pageId, userId: user.id, editing, seenAt: new Date() })
      .onConflictDoUpdate({
        target: [pagePresence.pageId, pagePresence.userId],
        set: { editing, seenAt: new Date() },
        where: sql`${pagePresence.editing} IS DISTINCT FROM EXCLUDED.editing OR ${pagePresence.seenAt} < now() - make_interval(secs => ${PRESENCE_THROTTLE_SECONDS})`,
      }),
    db
      .select({ name: users.name, editing: pagePresence.editing })
      .from(pagePresence)
      .innerJoin(users, eq(users.id, pagePresence.userId))
      .where(
        and(
          eq(pagePresence.pageId, pageId),
          ne(pagePresence.userId, user.id),
          gt(pagePresence.seenAt, sql`now() - make_interval(secs => ${PRESENCE_WINDOW_SECONDS})`),
        ),
      ),
    // Ongewijzigd sinds de vorige poll (zelfde updatedAt): niets uit `pages` nodig.
    unchanged
      ? Promise.resolve([])
      : db
          .select({ docSv: pages.docSv, hasDoc: sql<boolean>`${pages.doc} IS NOT NULL` })
          .from(pages)
          .where(eq(pages.id, pageId)),
  ]);

  const meta = metaRows[0];
  if (unchanged || !meta?.hasDoc) return { update: null, others, updatedAt };
  // De korte statusvector zegt al dat de browser alles heeft: `doc` (mogelijk groot, TOAST) niet lezen. Behalve als
  // de browser een oudere versie kende: weghalen maakt geen nieuwe tekens, dus dan ziet de statusvector er hetzelfde
  // uit terwijl er wel iets veranderde. (Na eigen opslaan stuurt de browser geen versie mee; dat was hij zelf.)
  const changedSince = Boolean(knownUpdatedAt) && knownUpdatedAt !== updatedAt;
  if (stateVectorB64 && meta.docSv && !changedSince && !serverHasNewUpdates(meta.docSv, stateVectorB64)) {
    return { update: null, others, updatedAt };
  }

  const [row] = await db.select({ doc: pages.doc }).from(pages).where(eq(pages.id, pageId));
  let update: string | null = null;
  if (row?.doc) {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, new Uint8Array(row.doc));
    if (!meta.docSv) {
      // Oudere pagina zonder doc_sv: eenmalig invullen zodat volgende polls `doc` kunnen overslaan.
      const sv = Buffer.from(Y.encodeStateVector(doc));
      void db.update(pages).set({ docSv: sv }).where(eq(pages.id, pageId)).catch(() => {});
    }
    const diff = stateVectorB64 ? Y.encodeStateAsUpdate(doc, fromBase64(stateVectorB64)) : Y.encodeStateAsUpdate(doc);
    // Een lege diff is 2 bytes; dan is er niets nieuws.
    if (diff.byteLength > 2) update = toBase64(diff);
    doc.destroy();
  }
  return { update, others, updatedAt };
}

/**
 * Maakt van een pagina een sjabloonpagina (welkom, werkplek, notulen, logboek, tips, …) en vult hem meteen op de
 * server (zie fillTemplate in src/lib/api/content.ts). Lukt het vullen nu niet, dan blijft de markering staan en
 * gebeurt het bij de eerste keer openen.
 */
export async function setTemplate(user: CurrentUser, pageId: string, template: string, refs: Record<string, string> = {}) {
  await requirePageLevel(user, pageId, can.edit);
  await db.update(pages).set({ content: { template, refs } }).where(eq(pages.id, pageId));
  const { fillTemplate } = await import("./api/content");
  await fillTemplate(user, pageId).catch((e) => console.error("Sjabloonpagina vullen mislukt", pageId, e));
}
