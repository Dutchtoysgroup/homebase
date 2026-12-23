import "server-only";
import { and, desc, eq, inArray, isNotNull, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { comments, notifications, pages, users } from "@/db/schema";
import { AccessError, batchPageAccess, getPageAccess, type CurrentUser } from "./access";
import { commentExcerpt } from "./comment-format";
import { planIdsFor } from "./day-plan-model";
import { describeFileValue } from "./db-model";
import { can } from "./permissions";
import { inboxRegelSleutel, listNotifications } from "./notifications";
import { t } from "./teksten";
import {
  MELDINGEN_PER_REGEL,
  REGELS_PER_KEER,
  groepeer,
  laterFout,
  lokaal,
  sorteer,
  type InboxMelding,
  type InboxRegel,
  type InboxWeergave,
  type LaterInfo,
  type TerugInfo,
} from "./inbox-nul-model";

/**
 * Inbox naar nul op de server (docs/ux-visie.md 4.1, besluit 8). Alles schrijft in bestaande vormen: afgehandeld is
 * `readAt`, later staat in `notifications.details`. Zo blijft alles geldig als de flag uit gaat: de oude Inbox ziet
 * afgehandeld en later als gelezen, en wat op later stond komt gewoon terug als ongelezen melding.
 *
 * De Labs-controle (vereisLab) zit in de serveracties en API-tools; het terugzetten van later draait altijd, los van
 * de flag (de minuutronde in src/background-jobs.ts, en bij het ophalen van de Inbox).
 */

const N = notifications;
// Dezelfde sleutel als de ongelezen-teller (unreadCount), zodat Te doen en de bel hetzelfde tellen.
const sleutel = inboxRegelSleutel;
const heeftLater = sql`coalesce(${N.details} ? 'later', false)`;
/** details zonder later en zonder de reden van terugkomen. */
const schoon = sql`(coalesce(${N.details}, '{}'::jsonb) - 'later' - 'terugOm' - 'terugOp' - 'terugTot' - 'terugWie' - 'terugSoort')`;

/**
 * Een open vraag aan jou (IB-5): dezelfde regel als "Wacht op jou" in Dagstart (openQuestions in day-proposal.ts). Een
 * update van een collega met een vraagteken, in een gesprek dat nog open is, die niet aan iemand anders gericht is en
 * waarna jij nog niets schreef.
 */
const vraagAanJou = (userId: string) => sql<boolean>`(${N.kind} = 'comment' and exists (
  select 1 from ${comments} c left join ${comments} w on w.id = c.parent_id
  where c.id = case when ${N.details} ->> 'commentId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then (${N.details} ->> 'commentId')::uuid end
    and c.author_id <> ${userId} and c.resolved_at is null and w.resolved_at is null and c.automation is null and c.body like '%?%'
    and (jsonb_array_length(c.mentions) = 0 or c.mentions ? ${userId})
    and not exists (select 1 from ${comments} mijn where mijn.page_id = c.page_id and mijn.author_id = ${userId} and mijn.created_at > c.created_at)))`;

function filterVan(weergave: InboxWeergave): SQL {
  switch (weergave) {
    case "todo":
      return isNull(N.readAt);
    case "later":
      return and(isNotNull(N.readAt), heeftLater)!;
    case "done":
      return and(isNotNull(N.readAt), sql`not ${heeftLater}`)!;
    case "mentions":
      return eq(N.kind, "mention");
    case "assigned":
      return inArray(N.kind, ["assigned", "boardOwner"]);
    case "saved":
      return isNotNull(N.savedAt);
  }
}

function volgordeVan(weergave: InboxWeergave, userId: string): SQL[] {
  const laatste = sql`max(${N.createdAt})`;
  if (weergave === "todo") {
    return [
      sql`bool_or(coalesce(${N.details} ? 'terugOm', false)) desc`,
      sql`max(case when ${N.details} ? 'terugOm' then ${N.details} ->> 'terugOp' end) desc nulls last`,
      sql`bool_or(${N.kind} in ('mention', 'assigned', 'boardOwner', 'staleBoard', 'teamRequest') or ${vraagAanJou(userId)}) desc`,
      sql`${laatste} desc`,
      sql`${sleutel} asc`,
    ];
  }
  if (weergave === "later") return [sql`min(${N.details} -> 'later' ->> 'tot') asc`, sql`${laatste} desc`, sql`${sleutel} asc`];
  return [sql`${laatste} desc`, sql`${sleutel} asc`];
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export interface InboxTellers {
  todo: number;
  later: number;
  mentions: number;
  assigned: number;
  saved: number;
  /** Wanneer het eerste van later terugkomt. */
  eersteTerug: string | null;
}

export interface InboxPagina {
  weergave: InboxWeergave;
  regels: InboxRegel[];
  meer: boolean;
  tellers: InboxTellers;
}

/** Tellers per tabblad, in regels (één per item), zoals het scherm ze toont. */
export async function inboxTellers(user: Pick<CurrentUser, "id">): Promise<InboxTellers> {
  const [r] = await db
    .select({
      todo: sql<number>`count(distinct ${sleutel}) filter (where ${N.readAt} is null)::int`,
      later: sql<number>`count(distinct ${sleutel}) filter (where ${N.readAt} is not null and ${heeftLater})::int`,
      mentions: sql<number>`count(distinct ${sleutel}) filter (where ${N.readAt} is null and ${N.kind} = 'mention')::int`,
      assigned: sql<number>`count(distinct ${sleutel}) filter (where ${N.readAt} is null and ${N.kind} in ('assigned', 'boardOwner'))::int`,
      saved: sql<number>`count(distinct ${sleutel}) filter (where ${N.savedAt} is not null)::int`,
      eersteTerug: sql<string | null>`min(${N.details} -> 'later' ->> 'tot') filter (where ${N.readAt} is not null and ${heeftLater})`,
    })
    .from(N)
    .where(eq(N.userId, user.id));
  return { todo: r?.todo ?? 0, later: r?.later ?? 0, mentions: r?.mentions ?? 0, assigned: r?.assigned ?? 0, saved: r?.saved ?? 0, eersteTerug: r?.eersteTerug ?? null };
}

/**
 * Eén bladzijde regels van een weergave. Bladert per regel (item), niet per melding (T5): `vanaf` is het aantal
 * regels dat de lijst al heeft. `zoek` zoekt op de titel van het item of de pagina.
 */
export async function haalInbox(user: CurrentUser, opts: { weergave: InboxWeergave; vanaf?: number; zoek?: string; aantal?: number }, nu = new Date()): Promise<InboxPagina> {
  // Wat van later terug had moeten komen, staat er nu ook als de minuutronde niet draait.
  await zetTerugVanLater(nu, user.id);
  const aantal = Math.min(Math.max(opts.aantal ?? REGELS_PER_KEER, 1), 100);
  const where = [eq(N.userId, user.id), filterVan(opts.weergave)];
  const zoek = opts.zoek?.trim().slice(0, 200);
  const basis = db.select({ k: sleutel }).from(N);
  const groepen = await (zoek
    ? basis.innerJoin(pages, eq(pages.id, N.pageId)).where(and(...where, sql`${pages.title} ilike ${"%" + escapeLike(zoek) + "%"}`))
    : basis.where(and(...where)))
    .groupBy(sleutel)
    .orderBy(...volgordeVan(opts.weergave, user.id))
    .limit(aantal + 1)
    .offset(Math.max(0, opts.vanaf ?? 0));
  const meer = groepen.length > aantal;
  const keys = groepen.slice(0, aantal).map((g) => g.k);
  const [regels, tellers] = await Promise.all([regelsVoor(user, keys, filterVan(opts.weergave)), inboxTellers(user)]);
  // Bij zoeken: een pagina waar je niet meer bij kunt, noemen we niet (de titel zou anders toch uitlekken).
  return { weergave: opts.weergave, regels: sorteer(zoek ? regels.filter((r) => r.titel) : regels, opts.weergave), meer, tellers };
}

/** De regels voor deze sleutels, met de meldingen erin die bij het filter horen (hooguit 50 per regel). */
export async function regelsVoor(user: CurrentUser, keys: string[], filter: SQL = sql`true`): Promise<InboxRegel[]> {
  if (!keys.length) return [];
  const paginaIds = keys.filter((k) => !k.startsWith("n:"));
  const losse = keys.filter((k) => k.startsWith("n:")).map((k) => k.slice(2));
  const rn = sql<number>`row_number() over (partition by ${sleutel} order by ${N.createdAt} desc)`.as("rn");
  const binnen = db
    .select({ id: N.id, pageId: N.pageId, actorId: N.actorId, vraag: vraagAanJou(user.id).as("vraag"), rn })
    .from(N)
    .where(and(eq(N.userId, user.id), filter, or(paginaIds.length ? inArray(N.pageId, paginaIds) : undefined, losse.length ? inArray(N.id, losse) : undefined)))
    .as("binnen");
  const rijen = await db.select({ id: binnen.id, pageId: binnen.pageId, actorId: binnen.actorId, vraag: binnen.vraag }).from(binnen).where(lte(binnen.rn, MELDINGEN_PER_REGEL));
  const items: InboxMelding[] = [];
  const erbij = new Map(rijen.map((r) => [r.id, { actorId: r.actorId, vraag: r.vraag }]));
  for (let i = 0; i < rijen.length; i += 100) {
    const deel = await listNotifications(user, 100, { ids: rijen.slice(i, i + 100).map((r) => r.id) });
    items.push(...deel.map((n) => ({ ...n, actorId: erbij.get(n.id)?.actorId ?? null, vraag: erbij.get(n.id)?.vraag ?? false })));
  }
  const echtePagina = new Map(rijen.map((r) => [r.id, r.pageId]));

  // Borden (titel en personenkolom), jouw rechten op de pagina's, en de deadline van items die nog open zijn.
  const zichtbaar = [...new Set(items.map((n) => n.pageId).filter((p): p is string => Boolean(p)))];
  const bordIds = [...new Set(items.map((n) => n.itemOf).filter((p): p is string => Boolean(p)))];
  const [niveaus, borden, chips] = await Promise.all([
    zichtbaar.length ? batchPageAccess(user, zichtbaar) : new Map(),
    bordIds.length ? db.select({ id: pages.id, title: pages.title, dbSchema: pages.dbSchema }).from(pages).where(inArray(pages.id, bordIds)) : [],
    zichtbaar.length ? import("./action-items").then((m) => m.taskChips(user, zichtbaar)) : [],
  ]);
  const deadlines = new Map(chips.flatMap((c) => (!c.missing && c.due && !c.done ? [[c.id, c.due] as const] : [])));
  const rechten = new Map(zichtbaar.map((p) => {
    const level = niveaus.get(p);
    return [p, { reageren: Boolean(level && can.comment(level)), bewerken: Boolean(level && can.edit(level)) }] as const;
  }));
  const bordMap = new Map(
    borden.map((b) => {
      const props = (b.dbSchema as { properties?: { type?: string; name?: string }[] } | null)?.properties ?? [];
      return [b.id, { titel: b.title || t("item.naamloos"), persoonKolom: props.find((p) => p.type === "person")?.name ?? null }] as const;
    }),
  );
  return groepeer(items, user.id, { borden: bordMap, rechten, deadlines }, echtePagina);
}

/** Eén regel opnieuw, zoals hij nu in deze weergave staat (of null als hij er niet meer in hoort). */
export async function regelVoor(user: CurrentUser, weergave: InboxWeergave, key: string): Promise<InboxRegel | null> {
  return (await regelsVoor(user, [key], filterVan(weergave)))[0] ?? null;
}

// --- Afhandelen, later, ongedaan maken -----------------------------------------------------------

/** Over welke meldingen het gaat: alles van één item, deze id's, of (alleen bij afhandelen) alles. */
export interface Doel {
  pageId?: string | null;
  ids?: string[];
  alles?: boolean;
}

/** Hoe een melding stond, zodat Ongedaan maken hem precies terugzet. */
export interface MeldingStand {
  id: string;
  gelezen: boolean;
  later: LaterInfo | null;
  terug: TerugInfo | null;
}

const isoTijd = z.iso.datetime({ offset: true });
const laterSchema = z.object({ tot: isoTijd, ofEerder: z.boolean(), gezetOp: isoTijd.optional() });
const terugSchema = z.object({
  om: z.enum(["tijd", "activiteit"]),
  op: z.string().max(40),
  tot: z.string().max(40).optional(),
  wie: z.string().max(200).optional(),
  soort: z.string().max(40).optional(),
});
export const standSchema = z.object({ id: z.uuid(), gelezen: z.boolean(), later: laterSchema.nullable(), terug: terugSchema.nullable() });
export const doelSchema = z
  .object({ pageId: z.uuid().nullish(), ids: z.array(z.uuid()).max(500).optional(), alles: z.boolean().optional() })
  .refine((d) => Boolean(d.pageId) || Boolean(d.ids?.length) || d.alles === true, { message: "Geef een item (pageId) of meldingen (ids)." });

function binnenDoel(user: Pick<CurrentUser, "id">, doel: Doel): SQL {
  const scope = doel.alles ? undefined : doel.pageId ? eq(N.pageId, doel.pageId) : inArray(N.id, doel.ids?.length ? doel.ids : ["00000000-0000-0000-0000-000000000000"]);
  return and(eq(N.userId, user.id), scope)!;
}

function standVan(r: { id: string; readAt: Date | null; details: unknown }): MeldingStand {
  const d = (r.details as Record<string, unknown> | null) ?? null;
  const l = d?.later as Record<string, unknown> | undefined;
  return {
    id: r.id,
    gelezen: Boolean(r.readAt),
    later: l && typeof l.tot === "string" ? { tot: l.tot, ofEerder: l.ofEerder === true, ...(typeof l.gezetOp === "string" ? { gezetOp: l.gezetOp } : {}) } : null,
    terug:
      d?.terugOm === "tijd" || d?.terugOm === "activiteit"
        ? {
            om: d.terugOm,
            op: String(d.terugOp ?? ""),
            ...(typeof d.terugTot === "string" ? { tot: d.terugTot } : {}),
            ...(typeof d.terugWie === "string" ? { wie: d.terugWie } : {}),
            ...(typeof d.terugSoort === "string" ? { soort: d.terugSoort } : {}),
          }
        : null,
  };
}

/** Stand vóór de wijziging, binnen dezelfde transactie vastgezet. */
async function standen(tx: Pick<typeof db, "select">, where: SQL): Promise<MeldingStand[]> {
  const rijen = await tx.select({ id: N.id, readAt: N.readAt, details: N.details }).from(N).where(where).for("update");
  return rijen.map(standVan);
}

/**
 * Afhandelen: de meldingen op gelezen ("Melding afgehandeld"). Ook wat van dit item op later stond, is daarna gewoon
 * afgehandeld. "Alles afhandelen" gaat alleen over Te doen (ongelezen): wat je op later zette, blijft op later staan en
 * komt gewoon terug. Geeft de stand van vóór de wijziging terug, voor Ongedaan maken.
 */
export async function handelAf(user: Pick<CurrentUser, "id">, doel: Doel, nu = new Date()): Promise<MeldingStand[]> {
  return db.transaction(async (tx) => {
    const where = and(binnenDoel(user, doel), doel.alles ? isNull(N.readAt) : or(isNull(N.readAt), heeftLater, sql`${N.details} ? 'terugOm'`))!;
    const voor = await standen(tx, where);
    if (!voor.length) return [];
    await tx.update(N).set({ readAt: sql`coalesce(${N.readAt}, ${nu.toISOString()}::timestamptz)`, details: sql`nullif(${schoon}, '{}'::jsonb)` }).where(inArray(N.id, voor.map((s) => s.id)));
    return voor;
  });
}

/** Hoeveel regels (items) deze meldingen samen zijn, voor "12 items afgehandeld". */
export async function aantalRegels(user: Pick<CurrentUser, "id">, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const [r] = await db.select({ n: sql<number>`count(distinct ${sleutel})::int` }).from(N).where(and(eq(N.userId, user.id), inArray(N.id, ids)));
  return r?.n ?? 0;
}

/** Weer naar Te doen: de gelezen meldingen (niet die op later) weer ongelezen. */
export async function terugNaarTeDoen(user: Pick<CurrentUser, "id">, doel: Doel): Promise<MeldingStand[]> {
  return db.transaction(async (tx) => {
    const voor = await standen(tx, and(binnenDoel(user, doel), isNotNull(N.readAt), sql`not ${heeftLater}`)!);
    if (!voor.length) return [];
    await tx.update(N).set({ readAt: null }).where(inArray(N.id, voor.map((s) => s.id)));
    return voor;
  });
}

/**
 * Later (besluit 8): op de ongelezen meldingen van dit item (of wat al op later stond) `details.later`, plus readAt
 * en mailedAt, zodat er intussen geen mail achteraan komt (T3). Hooguit 90 dagen vooruit (T6). Is alles van het item
 * al afgehandeld (later vanuit Afgehandeld), dan gaat de nieuwste melding op later, zoals "Terug naar Te doen" ook
 * alleen de nieuwste terugzet.
 */
export async function zetOpLater(user: Pick<CurrentUser, "id">, doel: Doel, later: { tot: string; ofEerder?: boolean }, nu = new Date()): Promise<MeldingStand[]> {
  const fout = laterFout(later.tot, nu);
  if (fout) throw new AccessError(fout);
  const waarde: LaterInfo = { tot: new Date(later.tot).toISOString(), ofEerder: later.ofEerder !== false, gezetOp: nu.toISOString() };
  return db.transaction(async (tx) => {
    const binnen = binnenDoel({ id: user.id }, { ...doel, alles: false });
    let voor = await standen(tx, and(binnen, or(isNull(N.readAt), heeftLater))!);
    if (!voor.length) {
      const [nieuwste] = await tx.select({ id: N.id }).from(N).where(binnen).orderBy(desc(N.createdAt), desc(N.id)).limit(1);
      if (nieuwste) voor = await standen(tx, eq(N.id, nieuwste.id));
    }
    if (!voor.length) return [];
    await tx
      .update(N)
      .set({
        readAt: sql`coalesce(${N.readAt}, ${nu.toISOString()}::timestamptz)`,
        mailedAt: sql`coalesce(${N.mailedAt}, ${nu.toISOString()}::timestamptz)`,
        details: sql`${schoon} || jsonb_build_object('later', ${JSON.stringify(waarde)}::jsonb)`,
      })
      .where(inArray(N.id, voor.map((s) => s.id)));
    return voor;
  });
}

/** Later opheffen: wat op later staat, komt nu terug in Te doen (zonder reden; je deed het zelf). */
export async function haalTerug(user: Pick<CurrentUser, "id">, doel: Doel): Promise<MeldingStand[]> {
  return db.transaction(async (tx) => {
    const voor = await standen(tx, and(binnenDoel(user, { ...doel, alles: false }), heeftLater)!);
    if (!voor.length) return [];
    await tx.update(N).set({ readAt: null, details: sql`nullif(${schoon}, '{}'::jsonb)` }).where(inArray(N.id, voor.map((s) => s.id)));
    return voor;
  });
}

/**
 * Ongedaan maken: zet de meldingen terug zoals ze stonden (gelezen, later en de reden van terugkomen). Alleen je eigen
 * meldingen; de mail blijft achterwege (mailedAt verandert niet).
 */
export async function herstel(user: Pick<CurrentUser, "id">, lijst: MeldingStand[], nu = new Date()): Promise<number> {
  const geldig = z.array(standSchema).max(1000).parse(lijst);
  const perStand = new Map<string, { stand: MeldingStand; ids: string[] }>();
  for (const s of geldig) {
    const k = JSON.stringify([s.gelezen, s.later, s.terug]);
    const e = perStand.get(k);
    if (e) e.ids.push(s.id);
    else perStand.set(k, { stand: s, ids: [s.id] });
  }
  let n = 0;
  await db.transaction(async (tx) => {
    for (const { stand, ids } of perStand.values()) {
      const extra: Record<string, unknown> = {};
      if (stand.later) extra.later = stand.later;
      if (stand.terug) {
        extra.terugOm = stand.terug.om;
        extra.terugOp = stand.terug.op;
        if (stand.terug.tot) extra.terugTot = stand.terug.tot;
        if (stand.terug.wie) extra.terugWie = stand.terug.wie;
        if (stand.terug.soort) extra.terugSoort = stand.terug.soort;
      }
      const rows = await tx
        .update(N)
        .set({
          readAt: stand.gelezen ? sql`coalesce(${N.readAt}, ${nu.toISOString()}::timestamptz)` : null,
          details: sql`nullif(${schoon} || ${JSON.stringify(extra)}::jsonb, '{}'::jsonb)`,
        })
        .where(and(eq(N.userId, user.id), inArray(N.id, ids)))
        .returning({ id: N.id });
      n += rows.length;
    }
  });
  return n;
}

/**
 * Terug van later, op tijd: wat op later stond en waarvan het moment voorbij is, weer ongelezen met de reden
 * (`terugOm: "tijd"`). Draait elke minuut (src/background-jobs.ts) en bij het ophalen van de Inbox, los van de flag.
 * mailedAt blijft staan, dus er komt geen mail achteraan.
 */
export async function zetTerugVanLater(nu = new Date(), userId?: string): Promise<number> {
  const rows = await db
    .update(N)
    .set({
      readAt: null,
      details: sql`${schoon} || jsonb_build_object('terugOm', 'tijd', 'terugOp', ${nu.toISOString()}::text, 'terugTot', ${N.details} -> 'later' ->> 'tot')`,
    })
    .where(
      and(
        userId ? eq(N.userId, userId) : undefined,
        isNotNull(N.readAt),
        sql`${N.details} ? 'later'`,
        sql`jsonb_typeof(${N.details} -> 'later' -> 'tot') = 'string'`,
        sql`(${N.details} -> 'later' ->> 'tot')::timestamptz <= ${nu.toISOString()}::timestamptz`,
      ),
    )
    .returning({ id: N.id });
  return rows.length;
}

// --- Antwoorden in de regel ------------------------------------------------------------------------

export interface RegelStand {
  status: { naam: string; kleur: string } | null;
  eigenaren: string[];
  /** Sta jij er al bij? Dan geen "Ik pak het op". */
  ikErbij: boolean;
  deadline: string | null;
  klaar: boolean;
  /** De laatste twee updates bij het item, oudste eerst. */
  updates: { id: string; wie: string; tekst: string; op: string }[];
}

/**
 * Wat je nodig hebt om te antwoorden zonder het item te openen (4.1): de laatste twee updates zelf (niet je meldingen
 * erover), en van een item de status, wie erbij staat en de deadline. Kolommen die jij niet mag zien, blijven leeg.
 */
export async function regelStand(user: CurrentUser, pageId: string): Promise<RegelStand> {
  const { page } = await getPageAccess(user, pageId);
  const [chips, updates] = await Promise.all([
    page.kind === "row" ? import("./action-items").then((m) => m.taskChips(user, [pageId])) : [],
    db
      .select({ id: comments.id, wie: users.name, automatisch: comments.automation, body: comments.body, bijlagen: comments.attachments, op: comments.createdAt })
      .from(comments)
      .innerJoin(users, eq(users.id, comments.authorId))
      .where(eq(comments.pageId, pageId))
      .orderBy(desc(comments.createdAt), desc(comments.id))
      .limit(2),
  ]);
  const chip = chips[0] && !chips[0].missing ? chips[0] : null;
  const namen = chip?.owners.length ? await db.select({ name: users.name }).from(users).where(inArray(users.id, chip.owners)).orderBy(users.name) : [];
  return {
    status: chip?.status ? { naam: chip.status.name, kleur: chip.status.color } : null,
    eigenaren: namen.map((n) => n.name),
    ikErbij: Boolean(chip?.owners.includes(user.id)),
    deadline: chip?.due ?? null,
    klaar: Boolean(chip?.done),
    updates: updates.reverse().map((u) => ({ id: u.id, wie: u.automatisch ?? u.wie, tekst: commentExcerpt(u.body, u.bijlagen.map((b) => describeFileValue(b).name), 280), op: u.op.toISOString() })),
  };
}

// --- Ik pak het op (besluit 24) ------------------------------------------------------------------

/**
 * "Ik pak het op": zet jou in de personenkolom van het item (de eerste kolom Persoon van het bord). Geen nieuw recht:
 * je moet het item mogen bewerken, en het bord controleert zijn eigen regels (updateRow). Geeft de oude waarde terug
 * voor Ongedaan maken.
 */
export async function pakOp(user: CurrentUser, pageId: string): Promise<{ kolom: string; propId: string; voor: string[]; al: boolean }> {
  const access = await getPageAccess(user, pageId);
  if (!can.edit(access.level) || access.page.kind !== "row") throw new AccessError(t("inboxNul.pakOp.mag"));
  const parent = access.ancestors.at(-1);
  const props = (parent?.dbSchema as { properties?: { id: string; type?: string; name?: string }[] } | null)?.properties ?? [];
  const kolom = props.find((p) => p.type === "person");
  if (!kolom) throw new AccessError(t("inboxNul.pakOp.geenKolom"));
  const voor = ((access.page.props as Record<string, unknown> | null)?.[kolom.id] as string[] | undefined) ?? [];
  const lijst = Array.isArray(voor) ? voor.filter((x): x is string => typeof x === "string") : [];
  if (lijst.includes(user.id)) return { kolom: kolom.name ?? "Persoon", propId: kolom.id, voor: lijst, al: true };
  const { updateRow } = await import("./databases");
  await updateRow(user, pageId, { props: { [kolom.id]: [...lijst, user.id] } });
  return { kolom: kolom.name ?? "Persoon", propId: kolom.id, voor: lijst, al: false };
}

/** Ongedaan maken van "Ik pak het op": de personenkolom terug zoals hij was. */
export async function zetPersonenTerug(user: CurrentUser, pageId: string, propId: string, waarde: string[]) {
  const { updateRow } = await import("./databases");
  await updateRow(user, pageId, { props: { [propId]: waarde } });
}

/** Voor de nul-staat: hoeveel er voor vandaag in Mijn werk staat: Mijn dag, Te laat en Vandaag samen. */
export async function vandaagInMijnWerk(user: CurrentUser): Promise<number> {
  const [{ myTasks }, { myWorkSections }, { getDayPlan }] = await Promise.all([import("./databases"), import("./my-work-model"), import("./day-plan")]);
  const [tasks, plan] = await Promise.all([myTasks(user), getDayPlan(user)]);
  const dag = lokaal(new Date()).dag;
  return myWorkSections(tasks, dag, planIdsFor(plan, dag))
    .filter((s) => s.key === "plan" || s.key === "overdue" || s.key === "today")
    .reduce((n, s) => n + s.count, 0);
}

/**
 * Mijn dag vanuit de Inbox (M): zet het item op je lijst voor vandaag, of haalt het eraf. Alleen wat in Mijn werk staat
 * kan op Mijn dag; bij een item waar je niet bij staat zeggen we dat, in plaats van het stil te laten verdwijnen.
 */
export async function wisselMijnDag(user: CurrentUser, pageId: string, op?: boolean): Promise<boolean> {
  const { addToDayPlan, getDayPlan, removeFromDayPlan } = await import("./day-plan");
  const erop = planIdsFor(await getDayPlan(user), lokaal(new Date()).dag).includes(pageId);
  const doel = op ?? !erop;
  if (!doel) await removeFromDayPlan(user, pageId);
  else {
    const { myTasks } = await import("./databases");
    if (!(await myTasks(user)).some((x) => x.id === pageId)) throw new AccessError(t("inboxNul.mijnDag.nietVanJou"));
    await addToDayPlan(user, pageId);
  }
  return doel;
}
