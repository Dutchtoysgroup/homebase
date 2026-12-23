import "server-only";
import * as Y from "yjs";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { pagePresence, pageVersions, pages, users } from "@/db/schema";
import { can } from "./permissions";
import { AccessError, getPageAccess, getPageAccessCached, requirePageLevel, type CurrentUser, type PageAccess } from "./access";
import { boardsInDoc, bordblokkenInDoc, extractText, FRAGMENT, fromBase64, liveBoardIds, personMentions, seedBlankLines, toBase64 } from "./yjs-text";
import { dashboardOf, withDashboard } from "./dashboard-model";
import { compressVersionDoc } from "./doc-codec";

/**
 * Pagina-inhoud als Yjs-document.
 *
 * Waarom Yjs al in versie 1: wijzigingen van twee mensen worden samengevoegd in plaats van overschreven,
 * en in versie 1.1 kan live samen bewerken (Hocuspocus) erop aansluiten zonder dat bestaande pagina's
 * omgezet hoeven te worden. In versie 1 stuurt de browser wijzigingen op en haalt hij elke paar seconden
 * die van anderen op.
 */

const isUuid = (s: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
const MAX_DOC_BYTES = 10 * 1024 * 1024;
const PRESENCE_WINDOW_SECONDS = 20;
/** Schrijf aanwezigheid pas opnieuw als status verandert of de vorige heartbeat >8s geleden was (blijft ruim binnen 20s). */
const PRESENCE_THROTTLE_SECONDS = 8;

/** Vergelijkt alleen toevoegingen. Een gelijke statusvector sluit gemiste verwijderingen niet uit. */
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
export async function loadDocWithMeta(user: CurrentUser, pageId: string, checkBoards = false) {
  await getPageAccessCached(user, pageId);
  const [row] = await db
    .select({ doc: pages.doc, hasText: sql<boolean>`length(btrim(${pages.searchText})) > 0` })
    .from(pages)
    .where(eq(pages.id, pageId));
  return {
    doc: row?.doc ? toBase64(row.doc) : null,
    hasText: Boolean(row?.hasText),
    hasBoards: checkBoards && boardsInDoc(row?.doc).length > 0,
    borden: bordblokkenInDoc(row?.doc),
  };
}

/**
 * Een notitie openen met dezelfde rechtencontrole als bij de pagina zelf. Alleen bij het daadwerkelijk
 * openen van een gedeelde notitie als bewerker bereiden we ook oude lege regels voor.
 */
export async function openNote(user: CurrentUser, pageId: string, withLinks = false, shared = false) {
  const access = await getPageAccess(user, pageId);
  const [note, links] = await Promise.all([
    noteForRow(access, shared),
    withLinks ? import("./page-links").then((m) => m.linksForPage(user, access)).catch(() => undefined) : undefined,
  ]);
  return { ...note, ...(links && { links }) };
}

/** Oudere notities kunnen nog lege regels zonder tekstknoop hebben. Geef alle bewerkers
 * dezelfde knoop zonder tekst, bewerker of bewerktijd te veranderen. */
function prepareSharedLines(bytes: Buffer) {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, new Uint8Array(bytes));
    const changed = doc.transact(() => seedBlankLines(doc.getXmlFragment(FRAGMENT)));
    if (!changed) return null;
    const state = Buffer.from(Y.encodeStateAsUpdate(doc));
    if (state.length > MAX_DOC_BYTES) return null;
    return { doc: state, docSv: Buffer.from(Y.encodeStateVector(doc)) };
  } finally {
    doc.destroy();
  }
}

/** Alleen voor de rij waarvoor de aanroeper al toegang heeft vastgesteld. */
export async function noteForRow(access: PageAccess, shared = false) {
  if (access.page.kind !== "row") throw new AccessError("Dit is geen notitie.");
  const editable = can.edit(access.level) && !access.page.deletedAt;
  const pageId = access.page.id;
  const read = () => db.select({ doc: pages.doc, updatedAt: pages.updatedAt }).from(pages).where(eq(pages.id, pageId));
  let [row] = await read();
  if (shared && editable && row?.doc) {
    const prepared = prepareSharedLines(row.doc);
    if (prepared) {
      // Alleen bij exact dezelfde inhoud. Is een ander ons voor, gebruik dan diens stand.
      const [saved] = await db.update(pages)
        .set(prepared)
        .where(and(eq(pages.id, pageId), eq(pages.doc, row.doc), isNull(pages.deletedAt)))
        .returning({ updatedAt: pages.updatedAt });
      if (saved) row = { doc: prepared.doc, updatedAt: saved.updatedAt };
      else [row] = await read();
    }
  }
  return { state: row?.doc ? toBase64(row.doc) : null, updatedAt: row?.updatedAt.toISOString(), editable };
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
  let newTeams: string[] = [];
  await db.transaction(async (tx) => {
    // Rij vergrendelen zodat twee gelijktijdige opslagen elkaar niet overschrijven.
    const [row] = await tx.execute<{ doc: Buffer | null; title: string; updated_at: Date | string; updated_by: string | null; content: unknown }>(
      sql`SELECT doc, title, updated_at, updated_by, content FROM pages WHERE id = ${pageId} FOR UPDATE`,
    );
    const doc = new Y.Doc();
    if (row?.doc) Y.applyUpdate(doc, new Uint8Array(row.doc));
    const before = mayMention ? personMentions(doc) : null;
    const teamsBefore = mayMention ? personMentions(doc, "team") : null;
    // Een pagina zonder tekst (net gemaakt) is het bewaren niet waard; met een reden (terugzetten) altijd wel.
    const worthKeeping = Boolean(opts.versionReason) || extractText(doc).trim().length > 0 || doc.getXmlFragment(FRAGMENT).toString().includes("<image");
    Y.applyUpdate(doc, update);
    // Vergelijk de volledige Yjs-stand. Na snel heropenen kan de tweede opslag eerder aankomen dan de
    // eerste. Yjs bewaart zulke toevoegingen én verwijderingen in de update totdat hun basis er is.
    // Een snapshot ziet alleen wat al verwerkt is en zou die tweede opslag ten onrechte weggooien.
    const state = Buffer.from(Y.encodeStateAsUpdate(doc));
    const changed = row?.doc ? !state.equals(row.doc) : state.length > 2;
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
    if (teamsBefore) newTeams = [...personMentions(doc, "team")].filter((id) => !teamsBefore.has(id));
    if (state.byteLength > MAX_DOC_BYTES) throw new AccessError("Deze pagina is te groot geworden. Verdeel hem over subpagina's.");
    const sv = Buffer.from(Y.encodeStateVector(doc));
    // Ook twee opslagen in dezelfde milliseconde moeten voor de volgende poll te onderscheiden zijn.
    const updatedAt = new Date(Math.max(Date.now(), new Date(row.updated_at).getTime() + 1));
    // Een dashboard houdt bij welke borden zijn blokken gebruiken (voor Borden en de zijbalk).
    const dashboard = dashboardOf(row?.content);
    const boards = dashboard ? liveBoardIds(doc) : null;
    const content = boards && boards.join() !== dashboard!.boards.join() ? { content: withDashboard(row?.content, { boards }) } : {};
    await tx
      .update(pages)
      .set({ doc: state, docSv: sv, searchText: extractText(doc), updatedAt, updatedBy: user.id, ...content })
      .where(eq(pages.id, pageId));
    doc.destroy();
  });
  // Melding voor wie je net noemde, als die de pagina kan openen.
  if (newMentions.length || newTeams.length) {
    const [{ pageAudience }, { notify }, { expandTeams }] = await Promise.all([import("./access"), import("./notifications"), import("./comments")]);
    const audience = await pageAudience(pageId);
    const gehad = new Set(newMentions.filter((id) => audience.has(id)));
    await notify({ userIds: gehad, actor: user, kind: "mention", pageId });
    // @team: dezelfde regels als in een update. Alleen een team waar je zelf in zit, en wie de pagina kan openen.
    for (const team of (await expandTeams(user, newTeams.filter(isUuid), audience)).teams) {
      const ids = team.members.filter((id) => !gehad.has(id));
      await notify({ userIds: ids, actor: user, kind: "mention", pageId, details: { team: team.name } });
      for (const id of ids) gehad.add(id);
    }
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
 * Sla het document alleen over als de browser de bijbehorende versie al heeft. Een statusvector alleen
 * zegt niets over verwijderingen, bijvoorbeeld bij openen vanuit de cache of na een eigen opslag.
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

  // Eén verbinding per poll. De andere lezers zien we in dezelfde
  // momentopname, ons eigen aanwezigheidsbericht hoort nooit in die lijst.
  const [row] = await db.execute<{
    others: PullResult["others"];
    doc?: Buffer | null;
    updated_at: Date | string;
  }>(sql`
    WITH aanwezigheid AS (
      INSERT INTO ${pagePresence} AS p (page_id, user_id, editing, seen_at)
      VALUES (${pageId}, ${user.id}, ${editing}, now())
      ON CONFLICT (page_id, user_id) DO UPDATE SET editing = excluded.editing, seen_at = excluded.seen_at
      WHERE p.editing IS DISTINCT FROM excluded.editing
         OR p.seen_at < now() - make_interval(secs => ${PRESENCE_THROTTLE_SECONDS})
    )
    SELECT to_json(ARRAY(SELECT ander FROM (
      SELECT u.name, p.editing FROM ${pagePresence} p JOIN ${users} u ON u.id = p.user_id
      WHERE p.page_id = ${pageId} AND p.user_id <> ${user.id}
        AND p.seen_at > now() - make_interval(secs => ${PRESENCE_WINDOW_SECONDS})
    ) ander)) AS others
    ${unchanged ? sql`` : sql`, doc, updated_at FROM ${pages} WHERE id = ${pageId}`}`);
  const others = row?.others ?? [];

  if (!row?.doc) return { update: null, others, updatedAt };
  // Diff rechtstreeks op de opgeslagen bytes, inclusief de verwijderingen. Geef de versie mee uit
  // dezelfde databaselezing, ook als iemand tussen de rechtencontrole en deze lezing heeft opgeslagen.
  const diff = stateVectorB64 ? Y.diffUpdate(row.doc, fromBase64(stateVectorB64)) : row.doc;
  return { update: diff.byteLength > 2 ? toBase64(diff) : null, others, updatedAt: new Date(row.updated_at).toISOString() };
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
