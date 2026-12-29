import "server-only";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { favorites, users } from "@/db/schema";
import * as access from "@/lib/access";
import { AccessError, type CurrentUser } from "@/lib/access";
import * as admin from "@/lib/admin";
import * as dbs from "@/lib/databases";
import { NOTITIE_SJABLONEN, notitieUitSjabloon } from "@/lib/notities-model";
import { LIJST_LEVELS } from "@/lib/lijst-delen-model";
import { IMPORT_TYPES, type ImportType } from "@/lib/monday-import-model";
import { CHECKLIST_ITEM_IDS } from "@/lib/board-checklist-model";
import { labVoor } from "@/lib/labs";
import { usageEnabled } from "@/lib/usage-model";
import * as docs from "@/lib/docs";
import { FeedbackError, feedbackInput, sendFeedback } from "@/lib/feedback";
import * as spacesLib from "@/lib/spaces";
import { can } from "@/lib/permissions";
import { describeHits, searchPages } from "@/lib/search";
import { DB_TEMPLATES, DB_TEMPLATE_LABELS } from "@/lib/db-templates";
import { SJABLOON_IDS, categorieNaam, isSjabloon, sjabloon, sjabloonBlokken, sjabloonTitel, zoekSjablonen } from "@/lib/paginasjablonen";
import { zoekTeamSjablonen } from "@/lib/team-sjabloon-model";
import { PAGE_TEMPLATES, PAGE_TEMPLATE_TITLES } from "@/lib/page-templates";
import { capture, captureInput } from "@/lib/capture";
import * as product from "@/lib/product-check";
import * as shots from "@/lib/photo-shots";
import * as excel from "@/lib/excel-compare";
import * as placements from "@/lib/placements";
import * as privateCols from "@/lib/personal-columns";
import { sortSchema, type Sort } from "@/lib/db-validation";
import { COLORS, applyView, sortedSubitems, subitemProperty, type Props, type View } from "@/lib/db-model";
import { canBeRequired, MAX_REQUIRED, missingRequired, requiredColumns, toggleRequired } from "@/lib/required-fields";
import { readContent, writeContent } from "./content";
import { runViaApi, stripBlocked } from "@/lib/api-scope";
import { apiBlockedIds } from "@/lib/api-block";
import { HUB_TEMPLATES } from "@/lib/hub-templates";
import { inputProperty, PropError, readableProps, resolveProps } from "./props";
import { computeRows } from "@/lib/db-compute";
import { TIME_ZONE } from "@/lib/automation-model";
import * as focusModel from "@/lib/focus-model";
import type { Startpakket } from "@/lib/startpakket-model";
import { t } from "@/lib/teksten";
import { LAB_FASES, LAB_FLAGS } from "@/lib/labs-model";

/**
 * Alles wat een gebruiker in Homebase kan, als tools. Eén register voor de MCP (/api/mcp en de platform-MCP)
 * en de REST-API (/api/v1/<tool>). Elke tool roept dezelfde functies aan als de app, met de gebruiker van de
 * sleutel of het platformverzoek; de rechtencontrole zit in die functies, niet hier.
 *
 * Bewust niet: inloggen/uitloggen, de live-sync van de editor (daar is write_page_content voor), uploads (ook de profielfoto), en de
 * Notion-import (vraagt een Notion-token; die blijft in Beheer).
 */

export interface Tool<S extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  input: S;
  /** Wijzigt iets. Lezen heeft `readOnlyHint` in de MCP. */
  write: boolean;
  /** Alleen voor beheerders van Homebase (zichtbaar én uitvoerbaar). */
  adminOnly?: boolean;
  run: (user: CurrentUser, input: z.infer<S>) => Promise<unknown>;
}

const tool = <S extends z.ZodType>(t: Tool<S>) => t as unknown as Tool;

const uuid = z.uuid();
const dateArg = z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/, "Gebruik YYYY-MM-DD of YYYY-MM-DDTHH:MM");
const level = z.enum(["read", "comment", "edit", "full"]).describe("read = lezen, comment = reageren, edit = bewerken, full = volledige toegang (ook delen, verplaatsen, verwijderen)");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Datum als JJJJ-MM-DD");
const target = {
  parentId: uuid.optional().describe("Maak hem als subpagina van deze pagina"),
  spaceId: uuid.optional().describe("Of in de wortel van deze ruimte (zonder beide: je privé-ruimte)"),
};
const person = z.string().min(1).describe("Collega: id, e-mailadres of naam");
const labFlag = z.enum(LAB_FLAGS).describe(`Functie in Homebase Labs: ${LAB_FLAGS.join(", ")}`);

/** Homebase Labs zoals in Instellingen: wat voor jou aan staat of wat je zelf hebt uitgezet. */
async function labsView(user: CurrentUser) {
  const { mijnLabsVoor } = await import("@/lib/labs");
  return (await mijnLabsVoor(user)).map((l) => ({ flag: l.flag, name: l.naam, description: l.uitleg, on: l.aan, turnedOffByMe: l.zelfUitgezet }));
}

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Een collega of een team, precies één van de twee. */
async function lijstOntvanger(user: CurrentUser, i: { person?: string; team?: string }) {
  if (Boolean(i.person) === Boolean(i.team)) throw new ToolError("Geef een collega (person) of een team (team), niet allebei.");
  return i.team ? { spaceId: await teamId(user, i.team) } : { userId: await colleagueId(i.person!) };
}

/** Een team (gedeelde ruimte) waar je zelf lid van bent, op id of naam. */
async function teamId(user: CurrentUser, team: string): Promise<string> {
  const mine = await access.myTeams(user);
  const hit = mine.find((x) => x.id === team) ?? mine.find((x) => x.name.trim().toLowerCase() === team.trim().toLowerCase());
  if (!hit) throw new ToolError(`Geen team "${team}" waar je lid van bent. Kies uit: ${mine.map((x) => x.name).join(", ") || "(geen)"}.`);
  return hit.id;
}

/** Een team voor het startpakket: een beheerder mag elk team kiezen, ook waar hij geen lid van is. */
async function pakketTeam(user: CurrentUser, team: string): Promise<string> {
  if (!user.isAdmin) return teamId(user, team);
  const all = await (await import("@/lib/startpakket")).alleStartpakketten(user);
  const hit = all.find((x) => x.teamId === team) ?? all.find((x) => x.team.trim().toLowerCase() === team.trim().toLowerCase());
  if (!hit) throw new ToolError(`Er is geen team "${team}".`);
  return hit.teamId;
}

const pakketUit = (p: Startpakket) => ({
  enabled: p.aan,
  lists: p.lijsten.map((l) => ({ name: l.naam, type: l.soort === "todo" ? "task" : "note" })),
  welcomePage: p.welkom && { title: p.welkom.titel, markdown: p.welkom.tekst },
  todos: p.stappen.map((s) => ({ title: s.tekst, day: s.dag })),
});

async function colleagueIds(refs: string[]): Promise<string[]> {
  if (!refs.length) return [];
  // Eén actuele lijst per opdracht, ook bij meerdere kijkers, bewerkers of vermeldingen.
  const all = await access.listColleagues();
  return refs.map(ref => {
    const n = ref.trim().toLowerCase();
    const hit = all.find(c => c.id === ref) ?? all.find(c => c.email.toLowerCase() === n);
    if (hit) return hit.id;
    const matches = all.filter(c => c.name.toLowerCase() === n);
    if (matches.length === 1) return matches[0].id;
    throw new AccessError(matches.length ? `Meerdere collega's heten "${ref}"; gebruik het e-mailadres.` : `Collega "${ref}" niet gevonden.`);
  });
}

async function colleagueId(ref: string) {
  return (await colleagueIds([ref]))[0];
}

/** Waar iets komt: onder een pagina, in een ruimte, of (zonder beide) in je privé-ruimte. */
async function where(user: CurrentUser, i: { parentId?: string; spaceId?: string }) {
  if (i.parentId) return { parentId: i.parentId };
  return { parentId: null, spaceId: i.spaceId ?? (await access.ensurePrivateSpace(user)).id };
}

function pageSummary(p: { id: string; title: string; icon?: string | null; kind?: string; parentId?: string | null }) {
  return { id: p.id, title: p.title || "Naamloos", icon: p.icon ?? null, kind: p.kind, parentId: p.parentId ?? null };
}

async function databaseView(user: CurrentUser, databaseId: string, sorts?: Sort[]) {
  const data = await dbs.getDatabaseForExport(user, databaseId);
  // Op de server in Nederlandse tijd (de server draait in UTC): today(), now() en gemaakt/bewerkt om.
  const ctx = { people: Object.fromEntries(data.people.map((p) => [p.id, p.name])), related: data.related, timeZone: TIME_ZONE };
  const { rows, errors } = computeRows(data.rows, data.schema, ctx);
  let ordered = rows;
  if (sorts?.length) {
    const view: View = { id: "api", name: "API", type: "table", filters: [], sorts };
    const context = { ...ctx, today: "", me: user.id };
    const children = sortedSubitems(rows, subitemProperty(data.schema, databaseId), data.schema, view, context);
    const childIds = new Set([...children.values()].flat().map(r => r.id));
    const parents = applyView(rows.filter(r => !childIds.has(r.id)), view, data.schema, context);
    ordered = parents.flatMap(r => [r, ...(children.get(r.id) ?? [])]);
  }
  return {
    id: data.id,
    title: data.title,
    canEdit: data.canEdit,
    canEditSchema: data.canEditSchema,
    locked: Boolean(data.schema.locked),
    properties: data.schema.properties,
    views: data.schema.views,
    // Sjablonen zonder hun tekst (die kan groot zijn); de tekst zie je door er een rij van te maken.
    templates: (data.schema.templates ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      title: t.title,
      default: Boolean(t.default),
      values: readableProps(data.schema, t.props as Props, ctx),
      hasContent: Boolean(t.blocks?.length),
    })),
    ...(data.schema.board
      ? {
          board: {
            groupProperty: data.schema.board.groupProperty,
            groups: data.schema.properties.find((p) => p.id === data.schema.board!.groupProperty)?.options ?? [],
            yourRights: data.board,
          },
        }
      : {}),
    ...(Object.keys(errors).length ? { formulaErrors: errors } : {}),
    rows: ordered.map((r) => ({ id: r.id, title: r.title, values: readableProps(data.schema, r.props, ctx), props: r.props, updatedAt: r.updatedAt })),
  };
}

async function rowProps(databaseId: string, user: CurrentUser, props: Record<string, unknown> | undefined) {
  if (!props) return undefined;
  return (await propResolver(databaseId, user, [props]))(props);
}

/** Haal alleen namen op voor de ingevulde velden, één keer voor de hele invoer van add_rows. */
async function propResolver(databaseId: string, user: CurrentUser, inputs: (Record<string, unknown> | undefined)[]) {
  const { schema } = await dbs.getDatabaseInfo(user, databaseId);
  const keys = new Set(inputs.flatMap(input => input ? Object.keys(input) : []));
  const linked = new Set<string>();
  let hasPeople = false;
  for (const key of keys) {
    const column = inputProperty(schema, key);
    if (column?.type === "person") hasPeople = true;
    if (column?.type === "relation" && column.relation) linked.add(column.relation.databaseId);
  }
  const [colleagues, boards] = await Promise.all([
    hasPeople ? access.listColleagues() : [],
    dbs.getDatabaseRows(user, [...linked]),
  ]);
  const related = Object.fromEntries(Object.entries(boards).map(([id, board]) => [id, board.rows]));
  return (props: Record<string, unknown>) => {
    try {
      return resolveProps(schema, props, colleagues, related);
    } catch (e) {
      if (e instanceof PropError) throw new AccessError(e.message);
      throw e;
    }
  };
}

/** Na add_row (1.60): welke verplichte kolommen nog leeg zijn, en welke items er al bijna zo heten. */
async function newItemHints(user: CurrentUser, databaseId: string, row: { id: string; title: string; props: Props; createdAt: string }) {
  const { schema, similar } = await dbs.getSimilarItems(user, databaseId, row);
  const missing = missingRequired(schema, row).map((c) => c.name);
  return { ...(missing.length ? { missing } : {}), ...(similar.length ? { similar } : {}) };
}

/** De titel van een nieuw item lezen zoals "+ item toevoegen" op het bord: een dag en @naam (bouwsteen F5). */
async function leesItem(user: CurrentUser, databaseId: string, titel: string) {
  const [{ parseLine }, { bordOpties, invoerKolommen, waardenUit }, { localParts }] = await Promise.all([
    import("@/lib/invoer-model"), import("@/lib/bord-invoer"), import("@/lib/automation-model"),
  ]);
  const { schema } = await dbs.getDatabaseInfo(user, databaseId);
  const kolommen = invoerKolommen(schema, await dbs.readOnlyColumns(user, databaseId));
  const personen = titel.includes("@") && kolommen.persoon ? await access.boardPeople(user, databaseId) : [];
  const nu = localParts(new Date());
  const regel = parseLine(titel, { vandaag: nu.day, nu: nu.time }, bordOpties(kolommen, personen));
  return {
    title: regel.titel,
    props: waardenUit(regel, kolommen),
    recognized: { day: regel.dag, ...(regel.tijd ? { time: regel.tijd } : {}), people: regel.stukken.flatMap((s) => (s.soort === "persoon" ? [{ id: s.id!, name: s.naam! }] : [])) },
  };
}

/** De titel van een to-do of notitie lezen zoals de invoer op het scherm. `datum` false: een notitie, dan geen datums. */
async function leesTitel(titel: string, opties: { datum?: boolean; labels?: boolean } = {}) {
  const [{ parseLine }, { herkendVan, opdrachtVan }, { localParts }] = await Promise.all([
    import("@/lib/invoer-model"), import("@/lib/invoer-tekst"), import("@/lib/automation-model"),
  ]);
  const nu = localParts(new Date());
  const regel = parseLine(titel, { vandaag: nu.day, nu: nu.time }, opties);
  return { ...opdrachtVan(regel), labels: regel.labels, recognized: { ...herkendVan(regel), ...(regel.labels.length ? { labels: regel.labels } : {}) } };
}

const automationSpec = z.object({
  boardId: uuid,
  automationId: uuid.optional(),
  automation: z.object({
    name: z.string().max(120).optional(),
    enabled: z.boolean().optional(),
    level: z.enum(["item", "subitem"]).optional(),
    trigger: z.record(z.string(), z.unknown()),
    conditions: z.array(z.unknown()).max(10).optional(),
    actions: z.array(z.unknown()).min(1).max(10),
  }),
});

async function checkConflicts(user: CurrentUser, i: z.infer<typeof automationSpec>) {
  const { automationInput } = await import("@/lib/automation-model");
  const { statusConflicts } = await import("@/lib/automation-conflicts");
  const { listAutomations } = await import("@/lib/automations");
  const draft = automationInput.parse(i.automation);
  const { automations } = await listAutomations(user, i.boardId);
  const { schema, perms } = await dbs.databaseScope(user, i.boardId);
  const { redactSchema } = await import("@/lib/board-model");
  return statusConflicts(redactSchema(schema, perms), { ...draft, id: i.automationId }, automations);
}

export const TOOLS: Tool[] = [
  // --- Wie en wat ------------------------------------------------------------------------------
  tool({
    name: "whoami",
    description: "Wie je bent in Homebase (naam, e-mail, beheerder ja/nee).",
    input: z.object({}),
    write: false,
    run: async (user) => ({ id: user.id, name: user.name, email: user.email, isAdmin: user.isAdmin }),
  }),
  tool({
    name: "get_settings",
    description: "Je persoonlijke instellingen in Homebase: narrowPages (pagina's smaller in plaats van over de hele breedte), updateReminder (hoe vaak de desktop-app vraagt om bij te werken), herinneringen en mail, showAssigned (taken van borden tonen in Notities & taken; Mijn werk en meldingen tonen ze altijd), theme en colorScheme (licht of donker, en het kleurschema), notificationMail (welke meldingen ook per mail komen), notificationPush (welke als push- of desktopmelding komen) en labs (de functies uit Homebase Labs die je uitprobeert: on = staat aan, turnedOffByMe = je hebt hem zelf uitgezet; leeg als je nergens aan meedoet).",
    input: z.object({}),
    write: false,
    run: async (user) => {
      const mail = await import("@/lib/notification-mail");
      return { ...(await (await import("@/lib/settings")).getSettings(user)), notificationMail: await mail.getNotificationMail(user), notificationPush: await mail.getNotificationPush(user), labs: await labsView(user) };
    },
  }),
  tool({
    name: "get_return_summary",
    description: "Terugblik per toegankelijk bord met gewijzigde deadlines, open vragen en actuele besluiten. Vanaf je vertrek of kies since (JJJJ-MM-DD). Zonder vertrek standaard vanaf zeven dagen geleden. Zet open eigen items op Mijn dag met set_day_plan.",
    input: z.object({ since: z.iso.date().optional() }),
    write: false,
    run: async (user, { since }) => (await import("@/lib/return-summary")).getReturnSummary(user, since),
  }),
  tool({
    name: "dismiss_return_summary",
    description: "Markeer je terugblik als bijgelezen met het vertrekmoment pending uit get_return_summary.",
    input: z.object({ start: z.iso.datetime() }),
    write: true,
    run: async (user, { start }) => (await import("@/lib/return-summary")).dismissReturn(user, start),
  }),
  tool({
    name: "get_away",
    description: "Of je als afwezig staat (awayUntil, tot en met die dag) en wie je vervanger is (standIn).",
    input: z.object({}),
    write: false,
    run: async (user) => (await import("@/lib/away")).getAway(user),
  }),
  tool({
    name: "set_away",
    description:
      "Zet jezelf als afwezig tot en met een dag (awayUntil, JJJJ-MM-DD), of weer aanwezig (awayUntil: null). Met standInId kies je een vervanger (een collega-id uit list_colleagues; null = geen): die krijgt zolang je afwezig bent ook je deadlinemails over items die de vervanger zelf mag zien. Collega's zien \"afwezig tot\" in het personenveld.",
    input: z.object({ awayUntil: day.nullable().optional(), standInId: uuid.nullable().optional() }),
    write: true,
    run: async (user, i) => (await import("@/lib/away")).setAway(user, i),
  }),
  tool({
    name: "update_settings",
    description:
      "Wijzig je persoonlijke instellingen. narrowPages: true = pagina's in leesbreedte, false = over de hele breedte (standaard). updateReminder: hoe vaak de desktop-app een melding geeft om bij te werken: \"elke\" = bij elke nieuwe versie (standaard), \"tien\" = pas als er tien nieuwe versies zijn, \"dagelijks\" = hooguit één keer per dag.",
    input: z.object({
      narrowPages: z.boolean().optional(),
      updateReminder: z.enum(["elke", "tien", "dagelijks"]).optional(),
      deadlineReminders: z.boolean().optional().describe("Melding in Homebase de dag vóór en op de dag van een deadline van je taken (standaard aan)"),
      reminderEmail: z.boolean().optional().describe("Herinneringen over je eigen to-do's (vandaag en morgen) ook per mail, één mail per ochtend (standaard uit)"),
      deadlineMail: z.enum(["team", "aan", "uit"]).optional().describe("Deadlinemails over items waar jij in een personenkolom staat: team = zoals het team van het bord het instelde (standaard; voorlopig uit tot de teamlead ze aanzet), aan = altijd (ook voor borden in je privé-ruimte, 3 dagen ervoor en op de dag zelf), uit = nooit"),
      digest: z.enum(["uit", "dagelijks", "wekelijks"]).optional().describe("Overzichtsmail: uit (standaard), dagelijks op werkdagen of wekelijks op maandag, om 8 uur"),
      showAssigned: z.boolean().optional().describe("Taken van borden en gedeelde borden waar je bij staat ook tonen in Notities & taken en list_notes (standaard aan). Mijn werk, my_tasks, herinneringen en mails tonen ze altijd"),
      theme: z.enum(["systeem", "licht", "donker"]).optional().describe("Uiterlijk: zoals het apparaat (standaard), altijd licht of altijd donker"),
      colorScheme: z.enum(["groen", "blauw", "paars", "roze", "oranje", "grijs"]).optional().describe("Kleurschema van Homebase (standaard groen)"),
      notificationPush: z
        .object(Object.fromEntries(["mention", "comment", "assigned", "share", "space", "automation", "change", "reminder"].map((k) => [k, z.boolean().optional()])) as Record<"mention" | "comment" | "assigned" | "share" | "space" | "automation" | "change" | "reminder", z.ZodOptional<z.ZodBoolean>>)
        .optional()
        .describe("Pushmeldingen (telefoon, browser) en systeemmeldingen van de desktop-app, per soort aan of uit (standaard alles aan): dezelfde soorten als notificationMail plus reminder (herinneringen en deadlines). In de inbox komt altijd alles."),
      notificationMail: z
        .object(Object.fromEntries(["mention", "comment", "assigned", "share", "space", "automation", "change"].map((k) => [k, z.boolean().optional()])) as Record<"mention" | "comment" | "assigned" | "share" | "space" | "automation" | "change", z.ZodOptional<z.ZodBoolean>>)
        .optional()
        .describe("Meldingen per mail (gebundeld: pas als je ze 10 minuten niet in Homebase zag, hoogstens één mail per kwartier), per soort aan of uit: mention (@), comment (updates en antwoorden), assigned, share, space, automation en change (wijzigingen op gevolgde pagina's). Standaard staat alles uit"),
      labs: z
        .partialRecord(labFlag, z.boolean())
        .optional()
        .describe("Homebase Labs voor jezelf, per functie: false = voor mij uitzetten, true = weer aanzetten. Weer aanzetten kan alleen als je tester bent of de functie voor iedereen aan staat; zelf aanzetten waar je niet voor gekozen bent, kan niet (dat doet een beheerder)."),
    }),
    write: true,
    run: async (user, { notificationMail, notificationPush, labs, ...rest }) => {
      if (labs) {
        const { zelfUitzetten } = await import("@/lib/labs");
        for (const [flag, on] of Object.entries(labs)) if (on !== undefined) await zelfUitzetten(user, flag, { weerAan: on });
      }
      const settings = await (await import("@/lib/settings")).setSettings(user, rest);
      const mail = await import("@/lib/notification-mail");
      return {
        ...settings,
        notificationMail: notificationMail ? await mail.setNotificationMail(user, notificationMail) : await mail.getNotificationMail(user),
        notificationPush: notificationPush ? await mail.setNotificationPush(user, notificationPush) : await mail.getNotificationPush(user),
        labs: await labsView(user),
      };
    },
  }),
  tool({
    name: "get_overview",
    description: "Je ruimtes met hun paginaboom (privé en gedeeld), pagina's die met je gedeeld zijn, favorieten en recent bewerkte pagina's. Begin hier om id's te vinden.",
    input: z.object({}),
    write: false,
    run: async (user) => {
      const [sb, vast] = await Promise.all([access.getSidebar(user), import("@/lib/zijbalk-gebruik").then((z) => z.vasteTeams(user.id))]);
      const space = (s: access.SidebarSpace) => ({
        id: s.space.id,
        name: s.space.name,
        kind: s.space.kind === "private" ? "privé" : "gedeeld",
        level: s.level,
        pinned: vast.includes(s.space.id),
        pages: s.pages.map(pageSummary),
      });
      return {
        spaces: [sb.privateSpace, ...sb.teamSpaces].filter(Boolean).map((s) => space(s!)),
        sharedWithMe: sb.sharedWithMe.map((p) => ({ ...pageSummary(p), level: p.level })),
        favorites: sb.favorites.map(pageSummary),
        recent: await access.recentPages(sb, 10),
      };
    },
  }),
  tool({
    name: "search_pages",
    description: "Zoek in titels, inhoud, veldwaarden (tekst, keuzes en personen op naam) en updates van alle pagina's, items en items waar je bij kunt (Nederlandse zoekfunctie, woorden als voorvoegsel). Elk resultaat heeft type (page, board, bord, item, subitem, todo, note) en, bij items en to-do's, de status als je die kolom mag zien.",
    input: z.object({ query: z.string().min(1).max(200), limit: z.number().int().min(1).max(50).optional() }),
    write: false,
    run: async (user, { query, limit }) => {
      const hits = await searchPages(user, query, limit ?? 20);
      const info = await describeHits(user, hits);
      return hits.map((h) => ({ ...h, snippet: h.snippet.replace(/<\/?b>/g, "**"), type: info[h.id]?.type ?? "page", status: info[h.id]?.status?.label ?? null }));
    },
  }),
  tool({
    name: "list_colleagues",
    description: "Actieve collega's in Homebase (id, naam, e-mail, en awayUntil als iemand afwezig is), om mee te delen of in een persoonskolom te zetten.",
    input: z.object({}),
    write: false,
    run: async () => access.listColleagues(),
  }),

  // --- Pagina's --------------------------------------------------------------------------------
  tool({
    name: "get_page",
    description: "Een pagina met zijn inhoud (standaard als Markdown), subpagina's, kruimelpad en je rechten. Voor een bord: de kolommen en items. Voor een item: ook de veldwaarden. Wie volledige toegang heeft, ziet ook met wie de pagina gedeeld is.",
    input: z.object({
      pageId: uuid,
      format: z.enum(["markdown", "blocks"]).optional().describe("markdown (standaard, verliest kolommen en verwijzingen) of blocks (BlockNote-JSON, verliest niets)"),
      includeContent: z.boolean().optional().describe("Standaard true"),
    }),
    write: false,
    run: async (user, { pageId, format, includeContent }) => {
      const a = await access.getPageAccess(user, pageId);
      const p = a.page;
      const result: Record<string, unknown> = {
        id: p.id,
        title: p.title || "Naamloos",
        icon: p.icon,
        kind: p.kind,
        parentId: p.parentId,
        space: { id: a.space.id, name: a.space.name, kind: a.space.kind === "private" ? "privé" : "gedeeld" },
        breadcrumb: a.ancestors.map((x) => ({ id: x.id, title: x.title || "Naamloos" })),
        level: a.level,
        canEdit: can.edit(a.level) && !p.deletedAt,
        inTrash: Boolean(p.deletedAt),
        fullWidth: p.fullWidth,
        updatedAt: p.updatedAt,
        children: (await access.childPages(pageId)).filter((c) => c.kind !== "row").map(pageSummary),
      };
      if (can.manage(a.level)) result.sharedWith = await access.listGrants(pageId);
      if (p.kind === "database") result.database = await databaseView(user, pageId);
      if (p.kind === "row") {
        const ctx = await dbs.getRowContext(user, pageId);
        if (ctx) result.row = ctx;
      }
      if (includeContent !== false && p.kind !== "database") result.content = await readContent(user, pageId, format ?? "markdown");
      return result;
    },
  }),
  tool({
    name: "create_page",
    description: "Maak een pagina, met optioneel inhoud in Markdown of uit een sjabloon (template; welke er zijn, met hun kopjes: list_page_templates).",
    input: z.object({
      ...target,
      title: z.string().max(300).optional(),
      icon: z.string().max(16).optional().describe("Emoji"),
      markdown: z.string().max(1_000_000).optional(),
      template: z.enum([...new Set([...PAGE_TEMPLATES, ...SJABLOON_IDS])] as [string, ...string[]]).optional(),
      teamTemplateId: uuid.optional().describe("Een eigen sjabloon van een team (list_page_templates, team)"),
    }),
    write: true,
    run: async (user, i) => {
      if ([i.markdown, i.template, i.teamTemplateId].filter(Boolean).length > 1) throw new AccessError("Kies markdown óf een sjabloon.");
      if (i.teamTemplateId) {
        const page = await (await import("@/lib/team-sjablonen")).paginaUitTeamSjabloon(user, i.teamTemplateId, await where(user, i), { title: i.title, icon: i.icon });
        return { id: page.id, title: page.title || "Naamloos", url: `/p/${page.id}` };
      }
      // De vijf oude sjablonen blijven zoals ze zijn; wie Labs › sjablonen heeft, krijgt daarvan de nieuwe versie.
      const oud = PAGE_TEMPLATES.find((x) => x === i.template);
      const nieuw = isSjabloon(i.template) && (!oud || (await labVoor(user, "sjablonen"))) ? i.template : null;
      const title = i.title ?? (nieuw ? sjabloonTitel(nieuw).trim() : oud ? PAGE_TEMPLATE_TITLES[oud]() : undefined);
      const page = await access.createPage(user, { ...(await where(user, i)), title });
      const icon = i.icon ?? (nieuw ? sjabloon(nieuw).icoon : undefined);
      if (icon) await access.setPageIcon(user, page.id, icon);
      if (nieuw) await writeContent(user, page.id, { blocks: sjabloonBlokken(nieuw), mode: "replace" });
      else if (oud) await docs.setTemplate(user, page.id, oud);
      if (i.markdown) await writeContent(user, page.id, { markdown: i.markdown, mode: "replace" });
      return { id: page.id, title: page.title || "Naamloos", url: `/p/${page.id}` };
    },
  }),
  tool({
    name: "list_page_templates",
    description: "De paginasjablonen per team (finance, klantenservice, marketing, automatisering, …): waarvoor je ze gebruikt, hoe, en welke kopjes erop staan. Met team (de naam) en teamTemplateId: een eigen sjabloon dat iemand van je team bewaarde; die staan vooraan. Zoeken met query. Aanmaken met create_page: template (id) of teamTemplateId. Een eigen pagina bewaren: save_page_template. Sjablonen met borden: list_hub_templates.",
    input: z.object({ query: z.string().max(200).optional() }),
    write: false,
    run: async (user, { query }) => {
      const eigen = zoekTeamSjablonen(query ?? "", await (await import("@/lib/team-sjablonen")).teamSjablonen(user));
      return [
        ...eigen.map((s) => ({ teamTemplateId: s.id, name: s.naam, icon: s.icoon, team: s.team, spaceId: s.spaceId, description: s.kort, addsDate: s.datum, createdBy: s.maker, url: `/p/${s.id}` })),
        ...zoekSjablonen(query ?? "").map((id) => {
          const s = sjabloon(id);
          return { id, name: s.naam, icon: s.icoon, category: categorieNaam(s.categorie), description: s.kort, guide: s.uitleg, headings: s.secties.map((x) => x.kop) };
        }),
      ];
    },
  }),
  tool({
    name: "save_page_template",
    description:
      "Bewaar een kopie van een pagina als sjabloon voor een team. De pagina zelf verandert niet. Iedereen in het team kan het sjabloon lezen en gebruiken; wie in het team mag bewerken, kan het aanpassen. Vinkjes gaan uit, genoemde collega's en to-do's worden gewone tekst, en borden gaan alleen mee als ze al in dat team staan (boardsLeftOut = hoeveel er achterbleven). addDate: nieuwe pagina's krijgen de datum van vandaag achter de titel. De tekst aanpassen: write_page_content op het id van het sjabloon; naam en icoon: update_page.",
    input: z.object({ pageId: uuid, spaceId: uuid.describe("Het team"), name: z.string().min(1).max(100), description: z.string().max(120).optional(), addDate: z.boolean().optional() }),
    write: true,
    run: async (user, i) => {
      const r = await (await import("@/lib/team-sjablonen")).bewaarAlsTeamSjabloon(user, i.pageId, { spaceId: i.spaceId, naam: i.name, kort: i.description, datum: i.addDate });
      return { teamTemplateId: r.id, name: r.naam, team: r.team, boardsLeftOut: r.borden, url: `/p/${r.id}` };
    },
  }),
  tool({
    name: "update_page_template",
    description: "Pas de uitleg (description) of addDate van een teamsjabloon aan, of haal het weg (deleted: true) en zet het weer terug (deleted: false). Weghalen kan wie het maakte, of wie volledige toegang tot het team heeft. Pagina's die er al uit gemaakt zijn, veranderen niet.",
    input: z.object({ teamTemplateId: uuid, description: z.string().max(120).optional(), addDate: z.boolean().optional(), deleted: z.boolean().optional() }),
    write: true,
    run: async (user, i) => {
      const m = await import("@/lib/team-sjablonen");
      if (i.deleted !== undefined) await m.haalTeamSjabloonWeg(user, i.teamTemplateId, !i.deleted);
      if (!i.deleted && (i.description !== undefined || i.addDate !== undefined)) await m.wijzigTeamSjabloon(user, i.teamTemplateId, { kort: i.description, datum: i.addDate });
      return { ok: true };
    },
  }),
  tool({
    name: "update_page",
    description: "Wijzig titel, icoon (null = weg) of volle breedte van een pagina.",
    input: z.object({
      pageId: uuid,
      title: z.string().max(300).optional(),
      icon: z.string().max(16).nullable().optional(),
      fullWidth: z.boolean().optional(),
    }),
    write: true,
    run: async (user, i) => {
      if (i.title !== undefined) await access.renamePage(user, i.pageId, i.title);
      if (i.icon !== undefined) await access.setPageIcon(user, i.pageId, i.icon);
      if (i.fullWidth !== undefined) await access.setFullWidth(user, i.pageId, i.fullWidth);
      return { ok: true };
    },
  }),
  tool({
    name: "write_page_content",
    description: "Schrijf de inhoud van een pagina: vervang alles (replace) of zet het achteraan (append). Geef Markdown, of BlockNote-blokken (zoals get_page met format=blocks ze geeft). Wordt samengevoegd met wat iemand tegelijk in de browser typt. Een verwijzing in de tekst is een inline element van type mention met props kind (page, task = to-do of item, person, of team), targetId en label: een genoemde collega krijgt een melding, en bij een team (waar je zelf in zit) krijgt iedereen die de pagina kan openen er een. Een grafiek voor een dashboard is een blok van type chart met props databaseId (het eerste bord), boards (JSON-tekst: een lijst met de id's van extra borden, maximaal 9; hun kolommen volgen het eerste bord op id of naam), kind (bar, donut, number of trend), groupBy (kolom-id, @board = per bord of @statusGroup = per statusgroep), metric (count, sum:kolom-id of avg:kolom-id), split (true: staven per bord in stukjes), measure en weeks (bij trend: open, created of done; 8, 12 of 26 weken), title en onlyOpen. Uitrekenen zonder blok: get_board_chart. Een werkblok is een blok van type work met props kind (person, workload, battery, deadlines of updates), title, boards (JSON-tekst: lijst met bord-id's, maximaal 10), people (JSON-tekst: gebruikers-id's of @me = wie de pagina bekijkt; bij person en workload), overdue (bij deadlines: ook wat te laat is) en limit (bij updates). Uitrekenen zonder blok: get_board_work. Een kalender over borden is een blok van type calendar met props title, sources (JSON-tekst: een lijst van { databaseId, dateProperty (kolom-id; leeg = de deadline van het bord), subitemDateProperty (kolom-id, leeg = deadline van de subitems, null = geen subitems), groups (\"all\", \"top\" of een lijst met groep-id's) }, maximaal 10), colorBy (board, person, status of group), label (none, owner of parent), range (month of week), weekends (true/false), times (tijden tonen, standaard true), hideNames (itemnamen verbergen) en lowest (alleen de laagste subitems: een item met subitems toont alleen zijn subitems).",
    input: z.object({
      pageId: uuid,
      mode: z.enum(["replace", "append"]),
      markdown: z.string().max(1_000_000).optional(),
      blocks: z.array(z.unknown()).max(5000).optional(),
    }),
    write: true,
    run: async (user, i) => writeContent(user, i.pageId, i),
  }),
  tool({
    name: "archive_item",
    description:
      "Archiveer een item op een bord (zoals in Monday): het verdwijnt van het bord en staat in het archief (list_archive), met wanneer, door wie en uit welke groep. Mijn werk, kalenders en tellers tellen het niet meer mee. Geeft previousGroupId terug; unarchive_item zet het terug.",
    input: z.object({ rowId: uuid }),
    write: true,
    run: async (user, i) => (await import("@/lib/archive")).archiveRow(user, i.rowId),
  }),
  tool({
    name: "unarchive_item",
    description: "Haal een item uit het archief, terug op het bord: naar groupId, of anders naar de groep waar het vandaan kwam (of de eerste gewone groep).",
    input: z.object({ rowId: uuid, groupId: z.string().min(1).max(40).optional() }),
    write: true,
    run: async (user, i) => (await import("@/lib/archive")).unarchiveRow(user, i.rowId, i.groupId),
  }),
  tool({
    name: "list_archive",
    description:
      "Het archief (zoals in Monday): één lijst (entries) van alles wat gearchiveerd is op de borden die je kunt zien, nieuwste eerst. Per regel kind (item, group of board), id, title, boardId, boardTitle, space, from (de groep waar een item vandaan kwam), inGroup (het item staat in die gearchiveerde groep), archivedAt (leeg = onbekend, van vóór Homebase dat bijhield), archivedBy {id, name}, count (subitems bij een item, items bij een groep) en canRestore. boards geeft per bord de gewone groepen (om naar terug te zetten). Filters: boardId, kind, month (jjjj-mm, of \"onbekend\"), archivedBy (gebruikers-id) en query (zoekt in titel, bord en groep). Gearchiveerd werk telt nergens mee als open werk (Mijn werk, Mijn dag, herinneringen, zoeken, tellers). Terugzetten: unarchive_item (met groupId), archive_group met archived: false, archive_board met archived: false.",
    input: z.object({
      boardId: uuid.optional(),
      kind: z.enum(["item", "group", "board"]).optional(),
      month: z.string().regex(/^(\d{4}-\d{2}|onbekend)$/).optional(),
      archivedBy: uuid.optional(),
      query: z.string().max(200).optional(),
    }),
    write: false,
    run: async (user, i) => {
      const { listArchive } = await import("@/lib/archive-list");
      const { archiveMonth } = await import("@/lib/archive-model");
      const all = await listArchive(user, { boardId: i.boardId });
      const q = i.query?.trim().toLocaleLowerCase("nl");
      const hit = (s: string | undefined | null) => Boolean(q && s?.toLocaleLowerCase("nl").includes(q));
      const entries = all.entries.filter(
        (e) =>
          (!i.kind || e.kind === i.kind) &&
          (!i.month || archiveMonth(e.archivedAt) === (i.month === "onbekend" ? "" : i.month)) &&
          (!i.archivedBy || e.archivedBy?.id === i.archivedBy) &&
          (!q || hit(e.title) || hit(e.boardTitle) || hit(e.from?.name) || hit(e.inGroup?.name)),
      );
      return { entries, boards: all.boards };
    },
  }),
  tool({
    name: "archive_group",
    description: "Archiveer een hele groep op een bord, met zijn items (archived: true): hij verdwijnt van het bord en staat in het archief (list_archive). false zet hem terug op het bord.",
    input: z.object({ databaseId: uuid, groupId: z.string().min(1).max(40), archived: z.boolean() }),
    write: true,
    run: async (user, i) => (await import("@/lib/archive")).setGroupArchived(user, i.databaseId, i.groupId, i.archived),
  }),
  tool({
    name: "get_property_usage",
    description:
      "Wat er van een kolom (kolom) afhangt, vóór je het verwijdert: deadline- en statuskolom, weergaven, formulieren, formules, samentellingen (ook in andere borden), automatiseringen, regels per kolom en grafieken op pagina's. Bij verwijderen via update_database_schema ruimt Homebase verwijzingen in het schema op, gaan regels per kolom weg en gaan automatiseringen die de kolom gebruiken uit.",
    input: z.object({ databaseId: uuid, propertyId: z.string().min(1).max(40) }),
    write: false,
    run: async (user, i) => ({ uses: await (await import("@/lib/property-usage")).propertyUsage(user, i.databaseId, i.propertyId) }),
  }),
  tool({
    name: "convert_action_items",
    description:
      "Actiepunten uit een notitie of notulen: zet alle open vinkjes (- [ ]) in de tekst om naar taken. Zonder bord in de regel wordt het een to-do voor jezelf; met een @-verwijzing naar een bord een item op dat bord, met de genoemde collega's als eigenaar. 'morgen', 'vrijdag', '12-12' en '!hoog' in de tekst werken als datum en prioriteit. Elke omgezette regel wordt een live chip naar de taak. Geeft created en skipped (met de reden) terug.",
    input: z.object({ pageId: uuid }),
    write: true,
    run: async (user, { pageId }) => (await import("@/lib/action-items")).convertActionItems(user, pageId),
  }),
  tool({
    name: "create_action_item",
    description:
      "Eén actiepunt maken, zoals Ctrl+Enter op een regel in een notitie: zonder boardId een to-do voor jezelf, met boardId een item op dat bord met assignees (gebruikers-id's) als eigenaar. Datum en prioriteit mogen in de tekst ('morgen', '!hoog').",
    input: z.object({
      text: z.string().min(1).max(300),
      boardId: uuid.optional(),
      assignees: z.array(uuid).max(20).optional(),
      sourcePageId: uuid.optional().describe("De notitie waar het actiepunt uit komt (optioneel)"),
    }),
    write: true,
    run: async (user, i) =>
      (await import("@/lib/action-items")).createActionItem(user, i.sourcePageId ?? null, { text: i.text, people: i.assignees, pages: i.boardId ? [i.boardId] : [] }),
  }),
  tool({
    name: "move_page",
    description: "Verplaats een pagina (met subpagina's) onder een andere pagina of naar de wortel van een ruimte. Vereist volledige toegang op de pagina en bewerkrecht op het doel.",
    input: z.object({ pageId: uuid, ...target }),
    write: true,
    run: async (user, i) => {
      if (!i.parentId && !i.spaceId) throw new AccessError("Geef parentId of spaceId.");
      await access.movePage(user, i.pageId, i.parentId ? { parentId: i.parentId } : { spaceId: i.spaceId });
      return { ok: true };
    },
  }),
  tool({
    name: "duplicate_page",
    description:
      "Dupliceer een pagina of bord met alles eronder (subpagina's, items, inhoud, bestanden en de automatiseringen van de borden). De kopie heet \"<titel> (kopie)\" en komt direct onder het origineel als je daar mag bewerken, anders bovenaan in je privé-ruimte. rows: false = zonder items (alleen de opzet: kolommen, groepen, weergaven, sjablonen). automations: false = zonder automatiseringen (met Teams of een webhook gaan ze alleen mee als je ze mag wijzigen). permissions: true = ook de rechten (wie welke kolommen en groepen ziet en aanpast, en met wie het gedeeld is); dat kan alleen met volledige toegang. Favorieten gaan nooit mee. Lezen van het origineel is genoeg.",
    input: z.object({ pageId: uuid, rows: z.boolean().optional(), automations: z.boolean().optional(), permissions: z.boolean().optional() }),
    write: true,
    run: async (user, { pageId, rows, automations, permissions }) => {
      const { duplicatePage } = await import("@/lib/duplicate");
      return duplicatePage(user, pageId, { rows, automations, permissions });
    },
  }),
  tool({
    name: "get_board_schedule",
    description: "De planning van een bord als waterval: per item begin, eind, duur (in werkdagen als het bord Alleen werkdagen heeft), waar het op wacht, wachttijd, speling, of het op het kritieke pad ligt, of het te vroeg begint, of het een mijlpaal is, en de basislijn met de afwijking (lateVsBaseline: positief = later klaar). Plus begin en eind van het project. dateProperty = kolom-id van de datumkolom (standaard die van de tijdlijn of de eerste).",
    input: z.object({ boardId: uuid, dateProperty: z.string().max(40).optional() }),
    write: false,
    run: async (user, { boardId, dateProperty }) => (await import("@/lib/schedule")).boardSchedule(user, boardId, dateProperty),
  }),
  tool({
    name: "reschedule_board_item",
    description: "Verzet een item op een bord: start en/of end (JJJJ-MM-DD). Alleen start = verplaatsen met dezelfde duur. Wat erop wacht (kolom Wacht op) en anders te vroeg zou beginnen, schuift mee, met dezelfde duur en de wachttijd; zet moveDependents op false om alleen dit item te verzetten. Met Alleen werkdagen valt een begin nooit in het weekend of op een sluitingsdag. Geeft terug wat er verschoof. Vraag de gebruiker eerst of wat erop wacht mee moet.",
    input: z.object({ rowId: uuid, start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), moveDependents: z.boolean().optional() }),
    write: true,
    run: async (user, { rowId, ...i }) => (await import("@/lib/schedule")).rescheduleItem(user, rowId, i),
  }),
  tool({
    name: "set_board_baseline",
    description: "Basislijn van een bord: action save legt de huidige planning vast (per item begin en eind; bewerkrecht nodig), clear haalt hem weg (volledige toegang). Zie get_board_schedule voor de afwijking.",
    input: z.object({ boardId: uuid, action: z.enum(["save", "clear"]), dateProperty: z.string().max(40).optional() }),
    write: true,
    run: async (user, { boardId, action, dateProperty }) => {
      const lib = await import("@/lib/schedule");
      if (action === "clear") return lib.clearBaseline(user, boardId).then(() => ({ ok: true }));
      return lib.saveBaseline(user, boardId, dateProperty);
    },
  }),
  tool({
    name: "get_closure_days",
    description: "De sluitingsdagen van het bedrijf (datum en naam). Op borden met Alleen werkdagen tellen ze niet mee, net als het weekend.",
    input: z.object({}),
    write: false,
    run: async () => (await import("@/lib/schedule")).closureDays(),
  }),
  tool({
    name: "set_closure_days",
    description: "Vervang de sluitingsdagen (alleen beheerders): de hele lijst, elk { date: JJJJ-MM-DD, name }. Hooguit 200.",
    input: z.object({ days: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), name: z.string().max(80).default("") })).max(200) }),
    write: true,
    adminOnly: true,
    run: async (user, { days }) => (await import("@/lib/schedule")).setClosureDays(user, days),
  }),
  tool({
    name: "list_hub_templates",
    description: "De hubsjablonen (Campagne, Contentplanning, Influencers, Fotoshoot, Productlancering, Project als waterval): per sjabloon de borden met hun groepen, kolommen, formulier en de automatiseringen (recepten) die meteen aan gaan. Aanmaken met create_from_hub_template.",
    input: z.object({}),
    write: false,
    run: async () => (await import("@/lib/hubs")).hubTemplateList(),
  }),
  tool({
    name: "create_from_hub_template",
    description: "Maak een hubsjabloon aan: een pagina met de borden van het sjabloon eronder, met hun groepen, kolommen, weergaven (kanban, kalender), formulier en automatiseringen, en op de pagina de deadlines van deze week, de stand van zaken, de formulieren en de borden. only: \"board\" = alleen het eerste bord (zoals de galerij bij Nieuw bord). Geef spaceId (bovenaan in een ruimte) of parentId (onder een pagina). title = eigen naam.",
    input: z.object({
      template: z.enum(HUB_TEMPLATES),
      spaceId: uuid.optional(),
      parentId: uuid.optional(),
      title: z.string().max(200).optional(),
      only: z.enum(["board"]).optional(),
    }),
    write: true,
    run: async (user, i) => {
      if (!i.spaceId && !i.parentId) throw new access.AccessError("Geef spaceId of parentId mee.");
      return (await import("@/lib/hubs")).createHub(user, i);
    },
  }),
  tool({
    name: "trash_page",
    description: "Zet een pagina (met subpagina's) in de prullenbak. Na 30 dagen is hij definitief weg.",
    input: z.object({ pageId: uuid }),
    write: true,
    run: async (user, { pageId }) => (await access.trashPage(user, pageId), { ok: true }),
  }),
  tool({
    name: "restore_page",
    description: "Haal een pagina terug uit de prullenbak.",
    input: z.object({ pageId: uuid }),
    write: true,
    run: async (user, { pageId }) => (await access.restorePage(user, pageId), { ok: true }),
  }),
  tool({
    name: "list_trash",
    description: "Pagina's in de prullenbak die je mag terugzetten. Teams in de prullenbak: list_trashed_spaces.",
    input: z.object({}),
    write: false,
    run: async (user) => access.listTrash(user),
  }),
  tool({
    name: "list_trashed_spaces",
    description: "Teams in de prullenbak die je mag terugzetten (met restore_shared_space).",
    input: z.object({}),
    write: false,
    run: async (user) => spacesLib.listTrashedSpaces(user),
  }),
  tool({
    name: "set_favorite",
    description: "Zet een pagina bij je favorieten (true) of haal hem eraf (false).",
    input: z.object({ pageId: uuid, favorite: z.boolean() }),
    write: true,
    run: async (user, { pageId, favorite }) => {
      const now = await db.query.favorites.findFirst({ where: and(eq(favorites.userId, user.id), eq(favorites.pageId, pageId)) });
      if (Boolean(now) !== favorite) await access.toggleFavorite(user, pageId);
      return { ok: true, favorite };
    },
  }),
  tool({
    name: "pin_team",
    description: "Zet een team bovenaan je eigen zijbalk (true) of haal hem daar weg (false). team is de naam of het id van een team waar je lid van bent. Alleen jij ziet dit; get_overview geeft per team pinned terug.",
    input: z.object({ team: z.string().min(1), pinned: z.boolean() }),
    write: true,
    run: async (user, { team, pinned }) => {
      await (await import("@/lib/zijbalk-gebruik")).zetTeamVast(user, await teamId(user, team), pinned);
      return { ok: true, pinned };
    },
  }),
  tool({
    name: "get_page_sharing",
    description: "Met wie een pagina, bord, notitie of to-do gedeeld is: collega's (grants) en teams (teamGrants), elk met hun niveau, plus de collega's (colleagues) en teams (teams) waarmee je nog kunt delen. Vereist volledige toegang.",
    input: z.object({ pageId: uuid }),
    write: false,
    run: async (user, i) => access.pageSharing(user, i.pageId),
  }),
  tool({
    name: "share_page",
    description: "Deel een pagina (met subpagina's), een bord, een notitie of een to-do met een collega (person) of met een team (team: naam of id van een team waar je zelf lid van bent), of wijzig het niveau. Met een team delen geldt voor alle leden, ook wie er later bij komt. Vereist volledige toegang (bij je eigen notities heb je die). De ontvangers krijgen een melding.",
    input: z.object({ pageId: uuid, person: person.optional(), team: z.string().min(1).optional(), level }),
    write: true,
    run: async (user, i) => {
      if (Boolean(i.person) === Boolean(i.team)) throw new ToolError("Geef een collega (person) of een team (team), niet allebei.");
      if (i.team) await access.sharePageWithTeam(user, i.pageId, await teamId(user, i.team), i.level);
      else await access.sharePage(user, i.pageId, await colleagueId(i.person!), i.level);
      return { ok: true };
    },
  }),
  tool({
    name: "unshare_page",
    description: "Stop met delen van een pagina met een collega (person) of een team (team).",
    input: z.object({ pageId: uuid, person: person.optional(), team: z.string().min(1).optional() }),
    write: true,
    run: async (user, i) => {
      if (Boolean(i.person) === Boolean(i.team)) throw new ToolError("Geef een collega (person) of een team (team), niet allebei.");
      if (i.team) await access.unsharePageWithTeam(user, i.pageId, await teamId(user, i.team));
      else await access.unsharePage(user, i.pageId, await colleagueId(i.person!));
      return { ok: true };
    },
  }),

  // --- Databases -------------------------------------------------------------------------------
  tool({
    name: "create_database",
    description: `Maak een bord als pagina (tabel, kalender of met groepen). Sjablonen: ${DB_TEMPLATES.join(", ")}. Met template "bord" krijg je een bord in de stijl van Monday: items in groepen (de keuzes van de kolom Groep), met kolommen Eigenaar, Status en Datum. Op een bord kun je per kolom en per groep afschermen wie hem ziet of aanpast (set_board_permission).`,
    input: z.object({ ...target, template: z.enum(DB_TEMPLATES).optional(), title: z.string().max(300).optional() }),
    write: true,
    run: async (user, i) => {
      const template = i.template ?? "leeg";
      const page = await dbs.createDatabase(
        user,
        await where(user, i),
        { template, title: i.title ?? (template === "leeg" || template === "bord" ? "Bord" : DB_TEMPLATE_LABELS[template]) },
      );
      return { id: page.id, url: `/p/${page.id}` };
    },
  }),
  tool({
    name: "import_monday_board",
    description:
      "Importeer een bord uit Monday via de Excel-export (Monday: ••• › Exporteren › Exporteer bord naar Excel). Groepen, kolommen, items, subitems, bijlagen (Homebase haalt ze op; lukt dat niet, dan uit zipBase64 met de bijlagen, of anders blijft de link staan) en updates (als ze in de export staan). Met preview: true krijg je eerst wat erin staat en per kolom (index, name, type) de voorgestelde soort; geef bij het importeren in columns/subColumns [{index, type}] om soorten te veranderen (types: text, status, select, multiSelect, person, date, number, files, url, email, phone, checkbox, skip). De import loopt op de achtergrond: volg hem met list_imports.",
    input: z.object({
      ...target,
      excelBase64: z.string().min(10).max(40_000_000).describe("Het .xlsx-bestand als base64"),
      zipBase64: z.string().max(60_000_000).optional().describe("Optioneel: de bijlagen als zip, base64"),
      title: z.string().max(200).optional(),
      preview: z.boolean().optional(),
      columns: z.array(z.object({ index: z.number().int().min(0), type: z.enum(IMPORT_TYPES as [ImportType, ...ImportType[]]) })).max(500).optional(),
      subColumns: z.array(z.object({ index: z.number().int().min(0), type: z.enum(IMPORT_TYPES as [ImportType, ...ImportType[]]) })).max(500).optional(),
    }),
    write: true,
    run: async (user, i) => {
      const { previewMondayImport, startMondayImport } = await import("@/lib/monday-import");
      const excel = Buffer.from(i.excelBase64, "base64");
      if (i.preview) return previewMondayImport(user, excel);
      const spaceId = i.parentId ? (await access.getPageAccess(user, i.parentId)).space.id : (i.spaceId ?? (await access.ensurePrivateSpace(user)).id);
      const plan = (cols?: { index: number; type: ImportType }[]) => cols?.map((c) => ({ ...c, name: "", samples: [] }));
      const { jobId } = await startMondayImport(user, {
        excel,
        attachments: i.zipBase64 ? Buffer.from(i.zipBase64, "base64") : null,
        targetSpaceId: spaceId,
        parentId: i.parentId ?? null,
        title: i.title,
        columns: plan(i.columns),
        subColumns: plan(i.subColumns),
      });
      return { jobId, status: "bezig", next: "Volg de voortgang met list_imports; als hij klaar is, staat het bord in rootPageId." };
    },
  }),
  tool({
    name: "export_database_excel",
    description: "Een bord als Excel-bestand (.xlsx, base64): één blad met alle items en subitems (met groep, hoofditem en alle kolommen) en een blad met alle updates. Alleen wat jij mag zien.",
    input: z.object({ databaseId: uuid }),
    write: false,
    run: async (user, { databaseId }) => {
      const { boardWorkbook } = await import("@/lib/board-export");
      const book = await boardWorkbook(user, databaseId);
      return { fileName: `${book.title.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 80) || "bord"}.xlsx`, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", base64: book.data.toString("base64") };
    },
  }),
  tool({
    name: "list_imports",
    description: "Je laatste imports (uit Notion en Monday): status (bezig, klaar, mislukt), aantallen, het log en rootPageId (het resultaat).",
    input: z.object({}),
    write: false,
    run: async (user) => {
      const { listImportJobs } = await import("@/lib/notion/jobs");
      return (await listImportJobs(user)).map((j) => ({ id: j.id, status: j.status, source: j.source, rootPageId: j.rootPageId, stats: j.stats, error: j.error, log: j.log.slice(-50), createdAt: j.createdAt, finishedAt: j.finishedAt }));
    },
  }),
  tool({
    name: "get_guide",
    description: "De gids van Homebase voor wie uit Monday komt: welk Monday-woord hier hoe heet en waar je het vindt (mondayWords), korte antwoorden op 'hoe doe ik…' (howTo), de woordenlijst (glossary) en hoe je Homebase op je telefoon zet. Gebruik dit om vragen als 'waar vind ik My Work' of 'hoe heet een workspace hier' te beantwoorden.",
    input: z.object({}),
    write: false,
    run: async () => {
      const tx = await import("@/lib/teksten");
      return {
        mondayWords: tx.MONDAY_WOORDEN.map(({ monday, homebase, waar }) => ({ monday, homebase, waar })),
        howTo: tx.GIDS_HOE.map(({ vraag, antwoord }) => ({ vraag, antwoord })),
        glossary: tx.WOORDENLIJST,
        phone: [tx.t("gids.telefoonUitleg"), tx.t("gids.iphone"), tx.t("gids.android"), tx.t("gids.push")],
        help: tx.t("gids.hulpTekst"),
      };
    },
  }),
  tool({
    name: "list_push_devices",
    description: "De apparaten waarop je pushmeldingen hebt aangezet (telefoon of browser), met id en sinds wanneer. Aanzetten kan alleen op het apparaat zelf, in Instellingen.",
    input: z.object({}),
    write: false,
    run: async (user) => (await import("@/lib/push")).listPushDevices(user),
  }),
  tool({
    name: "remove_push_device",
    description: "Zet pushmeldingen uit op een apparaat (id uit list_push_devices).",
    input: z.object({ id: uuid }),
    write: true,
    run: async (user, { id }) => ({ removed: await (await import("@/lib/push")).unsubscribePush(user, { id }) }),
  }),
  tool({
    name: "send_test_push",
    description: "Stuur een proefmelding naar al je apparaten met pushmeldingen. Geeft het aantal apparaten waar hij heen ging.",
    input: z.object({}),
    write: true,
    run: async (user) => ({ sent: await (await import("@/lib/push")).sendTestPush(user) }),
  }),
  tool({
    name: "get_database",
    description: "Kolommen, weergaven en alle items van een bord. Elke item heeft `values` (op kolom- en optienaam) en `props` (op id). Optionele sorts (property, dir asc/desc en eventueel subitemProperty) sorteren de subitems per hoofditem.",
    input: z.object({ databaseId: uuid, sorts: z.array(sortSchema).max(5).optional() }),
    write: false,
    run: async (user, { databaseId, sorts }) => databaseView(user, databaseId, sorts),
  }),
  tool({
    name: "update_database_schema",
    description: "Vervang de kolommen en weergaven van een bord (het hele schema zoals get_database het geeft: properties en views, optioneel locked; zonder locked blijft het slot zoals het is). Sjablonen blijven altijd staan; die beheer je met save_row_as_template, update_row_template en delete_row_template. Veldtypes: text, number (numberFormat plain/euro/percent; numberUnit = eigen eenheid achter het getal, bv. \"stuks\"; numberSummary = wat er op een bord onder de groep staat: sum, avg, median, min, max, count of none), select, multiSelect, status, date, person, checkbox, url, phone, email, place, files (bestanden, als bestand-id/naam of als https-link, bijvoorbeeld naar Box; uploaden kan alleen in de app), relation (relation.databaseId; naar de eigen bord met subitems: true = hoofditem van subitems (maak subitems liever met add_subitem), of dependsOn: true = Wacht op voor afhankelijkheden in de tijdlijn), rollup (rollup: relation, target, fn; fn min/max werkt ook op datums (vroegste/laatste); onlyOpen: true telt alleen gekoppelde items die niet klaar of gestopt zijn, bv. fn min op een deadline = volgende deadline), en op een bord met subitems per kolom level: item of subitem (leeg = allebei), formula (formula.expression, bv. prop(\"Prijs\") * 2), id (idPrefix), createdTime, lastEditedTime, createdBy, lastEditedBy, completedTime (Afgerond op: Homebase zet het tijdstip als de status in de groep klaar komt en maakt het leeg als hij terug gaat; bij een nieuw kolom krijgen items die al klaar zijn het moment uit het activiteitenlog). Weergaven: table, board, calendar (dateProperty; op een bord mag dat een datumkolom van subitems zijn, dan toont de kalender de subitems), form (formulier, zie get_form; form = { title, description, questions: [{ property, label, help, required, options }], audience, closed, thanks, group }: options = de keuze-id's die een vraag toont (leeg = alle), group = op een bord de groep waarin inzendingen binnenkomen; een bord kan meer formulieren hebben), timeline (dateProperty met begin en eind, timelineScale day/week/month, groupBy kleurt de balken), list, gallery, ticktick (alleen voor notitiedatabases: groupBy = keuzeveld met de lijsten; vastzetten is het vinkje Vastgezet); met filters, sorts (property, dir en optioneel subitemProperty), groupBy, visible, hidden (kolom-id's die de weergave verbergt; op een bord zijn de weergaven de tabbladen boven het bord), colorRules en mine (Mijn weergave: iedereen ziet alleen de items waar hij of zij in een persoonskolom staat, ook via subitems; zonder opgeslagen weergave met mine heeft elk bord een ingebouwd tabblad Mijn weergave). Filters: { property, op, value }; naast is/isNot/contains enz. ook isAnyOf en isNoneOf (value = lijst met keuze-id's, voor keuze, status en meerkeuze) en inGroup (status, value = todo, doing of done). Een keuze- of statusveld kan defaultOption hebben: de keuze-id die een nieuw item krijgt als er niets is ingevuld. Een bord kan board.itemName hebben: hoe een item daar heet (bv. campagne); de knop en de eerste kolom heten dan zo. Planning (waterval): schedule.workdays (alleen werkdagen: weekend en sluitingsdagen tellen niet mee), schedule.lagProperty (kolom-id van een getalkolom met de wachttijd in dagen na wat een item op wacht; negatief = overlap) en schedule.milestoneProperty (kolom-id van een vinkjeskolom: aangevinkt = mijlpaal, een ruit op de tijdlijn). Op een bord kan een groep (een keuze van het groepveld) archive: true hebben: een archiefgroep, die in de app standaard dicht staat en zijn items pas laadt als je hem openklapt (get_database geeft wel altijd alle items).",
    input: z.object({
      databaseId: uuid,
      schema: z.object({
        properties: z.array(z.unknown()),
        views: z.array(z.unknown()),
        locked: z.boolean().optional(),
        board: z.record(z.string(), z.unknown()).optional(),
        schedule: z.record(z.string(), z.unknown()).optional(),
      }),
    }),
    write: true,
    run: async (user, i) => {
      const current = (await dbs.getDatabaseInfo(user, i.databaseId)).schema;
      // board en schedule vullen aan wat er al staat (get_database geeft board met extra's zoals groups en yourRights).
      const { groups: _g, yourRights: _r, ...board } = i.schema.board ?? {};
      return dbs.saveSchema(user, i.databaseId, {
        ...i.schema,
        locked: i.schema.locked ?? current.locked,
        ...(current.board ? { board: { ...current.board, ...board } } : {}),
        ...(i.schema.schedule ? { schedule: { ...current.schedule, ...i.schema.schedule } } : {}),
      });
    },
  }),
  tool({
    name: "compare_product_documents",
    description: "Vergelijk twee leesbare Homebase-documenten of itemteksten op meetbare productspecificaties. Maximaal 50 mogelijke verschillen met passages en bronlinks. Het lokale model kan verschillen missen.",
    input: product.documentPair,
    write: false,
    run: product.compareDocuments,
  }),
  tool({
    name: "review_product_difference",
    description: "Leg het oordeel van een collega bij de twee bronpassages vast. Gebruik fingerprint uit compare_product_documents en error (fout), rounding (afronding), variant of null (wissen). Vereist reactierecht op beide documenten.",
    input: product.reviewInput,
    write: true,
    run: product.reviewProduct,
  }),
  tool({
    name: "list_photo_shots",
    description: "Bekijk de opnamelijst met de eigen details per aanvraag. Alleen zichtbaar bij toegang tot alle betrokken items.",
    input: z.object({ boardId: uuid }),
    write: false,
    run: (user, { boardId }) => shots.listShots(user, boardId),
  }),
  tool({
    name: "create_photo_shot",
    description: "Bundel twee tot vijftig zichtbare, bewerkbare hoofditems op dit bord tot één opname. Elk item blijft zelfstandig.",
    input: shots.newShot,
    write: true,
    run: shots.createShot,
  }),
  tool({
    name: "link_photo_shot",
    description: "Koppel één bronfoto, via sourceUrl (https) of imageBase64 (jpg, png of webp tot 10 MB). Plaatst een update bij iedere aanvraag. Kan één keer per opname.",
    input: shots.linkShot,
    write: true,
    run: (user, input) => shots.finishShot(user, input),
  }),
  tool({
    name: "cancel_photo_shot",
    description: "Hef de bundeling op zolang er geen foto is gekoppeld. De aanvragen blijven staan.",
    input: shots.shotRef,
    write: true,
    run: shots.cancelShot,
  }),
  tool({
    name: "read_excel_rows",
    description: "Lees de bladen van een xlsx (base64, maximaal 8 MB) voor compare_board_excel.",
    input: z.object({ base64: z.string().max(11200000) }),
    write: false,
    run: async (_user, { base64 }) => excel.readWorkbook(Buffer.from(base64, "base64")),
  }),
  tool({
    name: "compare_board_excel",
    description: "Vergelijk rows inclusief kopregel met zichtbare actieve hoofditems. Mapping koppelt Excel-kolom (vanaf 0) aan veld-id of title. key is het sleutelveld, groupId de groep voor nieuwe items. Lege cellen blijven ongemoeid.",
    input: excel.compareInput,
    write: false,
    run: excel.compareExcel,
  }),
  tool({
    name: "apply_board_excel",
    description: "Pas met dezelfde invoer alleen gekozen verschillen toe. Geef maximaal 200 id’s uit compare_board_excel mee in choices. Vergelijk opnieuw na een wijziging.",
    input: excel.applyInput,
    write: true,
    run: excel.applyExcel,
  }),
  tool({
    name: "list_placed_items",
    description: "Bekijk op dit bord de zichtbare items uit andere borden. Open het oorspronkelijke item via rowId voor de status, deadline en updates.",
    input: z.object({ boardId: uuid }),
    write: false,
    run: (user, { boardId }) => placements.listPlacements(user, boardId),
  }),
  tool({
    name: "place_board_item",
    description: "Toon een bestaand item op een tweede bord of verander daar de groep en plaats. Position is het aantal eigen rijen ervoor. Toegang tot het bronbord blijft vereist.",
    input: placements.placementInput,
    write: true,
    run: placements.placeItem,
  }),
  tool({
    name: "remove_placed_item",
    description: "Verwijder alleen de extra plaatsing van het item op dit bord.",
    input: z.object({ boardId: uuid, rowId: uuid }),
    write: true,
    run: (user, { boardId, rowId }) => placements.unplaceItem(user, boardId, rowId),
  }),
  tool({
    name: "list_private_columns",
    description: "Je eigen privékolommen op een bord met per kolom de waarden per zichtbaar item-id. Ze staan los van get_database.",
    input: z.object({ boardId: uuid }),
    write: false,
    run: (user, { boardId }) => privateCols.listPrivateColumns(user, boardId),
  }),
  tool({
    name: "save_private_column",
    description: "Maak een eigen privékolom op een bord. Met columnId wijzig je de naam van een bestaande privékolom.",
    input: privateCols.columnInput,
    write: true,
    run: privateCols.savePrivateColumn,
  }),
  tool({
    name: "set_private_cell",
    description: "Bewaar een privéwaarde voor een zichtbaar item of subitem. Een lege tekst wist de waarde.",
    input: privateCols.cellInput,
    write: true,
    run: privateCols.setPrivateCell,
  }),
  tool({
    name: "delete_private_column",
    description: "Verwijder je eigen privékolom inclusief alle waarden.",
    input: z.object({ boardId: uuid, columnId: uuid }),
    write: true,
    run: (user, { boardId, columnId }) => privateCols.deletePrivateColumn(user, boardId, columnId),
  }),
  tool({
    name: "move_board_group",
    description: "Verplaats een bordgroep naar de positie van een andere groep. Geef de groep-id’s uit get_database. Archiefgroepen blijven staan.",
    input: z.object({ databaseId: uuid, groupId: z.string().min(1), targetId: z.string().min(1) }),
    write: true,
    run: (user, { databaseId, groupId, targetId }) => dbs.moveBoardGroup(user, databaseId, groupId, targetId),
  }),
  tool({
    name: "set_board_column_width",
    description: "Zet de breedte van een kolom in de hoofdtabel van een bord (in pixels, 60 tot 800), voor iedereen die het bord opent. column is een kolom-id of kolomnaam, of \"title\" voor de kolom met de naam van het item. width null zet de standaardbreedte terug.",
    input: z.object({ databaseId: uuid, column: z.string().min(1), width: z.number().int().min(60).max(800).nullable() }),
    write: true,
    run: async (user, i) => {
      const { schema } = await dbs.getDatabaseInfo(user, i.databaseId);
      if (!schema.board) throw new AccessError("Kolombreedtes zijn er alleen op een bord.");
      const key = i.column === "title" ? "title" : (schema.properties.find((p) => p.id === i.column) ?? schema.properties.find((p) => p.name.toLowerCase() === i.column.toLowerCase()))?.id;
      if (!key) throw new AccessError(`Onbekende kolom "${i.column}".`);
      const widths = { ...(schema.board.widths ?? {}) };
      if (i.width === null) delete widths[key];
      else widths[key] = i.width;
      const saved = await dbs.saveSchema(user, i.databaseId, { ...schema, board: { ...schema.board, widths } });
      return { column: key, width: i.width, widths: saved.board?.widths ?? {} };
    },
  }),
  tool({
    name: "set_required_columns",
    description: "Kies welke kolommen van een bord verplicht zijn bij nieuwe items (bijvoorbeeld Eigenaar en Deadline). Het is een waarschuwing, geen blokkade: een nieuw item zonder die velden krijgt in de app een gemarkeerde cel en een melding, en add_row noemt ze in `missing`. Alleen items die ná het instellen zijn gemaakt tellen mee. columns = kolomnamen of -id's (maximaal 10; formules, samentellingen, vinkjes en automatische kolommen kunnen niet); een lege lijst zet het uit.",
    input: z.object({ databaseId: uuid, columns: z.array(z.string().min(1)).max(MAX_REQUIRED) }),
    write: true,
    run: async (user, i) => {
      const { schema } = await dbs.getDatabaseInfo(user, i.databaseId);
      if (!schema.board) throw new AccessError("Verplichte velden zijn er alleen op een bord.");
      const ids = i.columns.map((c) => {
        const col = schema.properties.find((p) => p.id === c) ?? schema.properties.find((p) => p.name.toLowerCase() === c.toLowerCase());
        if (!col) throw new AccessError(`Onbekende kolom "${c}".`);
        if (!canBeRequired(col)) throw new AccessError(`"${col.name}" kan niet verplicht zijn (dat kan alleen bij kolommen die je zelf invult, op itemniveau).`);
        return col.id;
      });
      const now = new Date().toISOString();
      let next = schema;
      for (const id of requiredColumns(schema).map((c) => c.id)) if (!ids.includes(id)) next = toggleRequired(next, id, false, now);
      for (const id of ids) next = toggleRequired(next, id, true, now);
      const saved = await dbs.saveSchema(user, i.databaseId, next);
      return { required: requiredColumns(saved).map((c) => ({ id: c.id, name: c.name })), since: saved.board?.required?.since ?? null };
    },
  }),
  tool({
    name: "add_database_option",
    description: "Voeg een optie toe aan een keuze-, meerkeuze- of statuskolom.",
    input: z.object({
      databaseId: uuid,
      property: z.string().min(1).describe("Kolom-id of kolomnaam"),
      name: z.string().min(1).max(100),
      color: z.enum(COLORS).optional(),
      group: z.enum(["todo", "doing", "done", "closed"]).optional().describe("Alleen voor status: te doen, bezig, klaar of gesloten (zoals Geannuleerd: niet open en niet klaar)"),
    }),
    write: true,
    run: async (user, i) => {
      const data = await dbs.getDatabaseInfo(user, i.databaseId);
      const prop = data.schema.properties.find((p) => p.id === i.property) ?? data.schema.properties.find((p) => p.name.toLowerCase() === i.property.toLowerCase());
      if (!prop) throw new AccessError(`Onbekende kolom "${i.property}".`);
      const option = { id: `opt_${crypto.randomUUID().slice(0, 8)}`, name: i.name, color: i.color ?? "gray", ...(i.group ? { group: i.group } : {}) };
      return dbs.addOption(user, i.databaseId, prop.id, option);
    },
  }),
  tool({
    name: "add_row",
    description: "Voeg een item toe aan een bord. In het antwoord staan ook `missing` (verplichte kolommen van het bord die nog leeg zijn: vul ze aan met update_row of vraag erom) en `similar` (bestaande items met een bijna gelijke naam: kijk of het geen dubbel is). `values` mag op kolomnaam of -id; opties op naam, personen op e-mail of naam, datums als JJJJ-MM-DD, relaties als item-id of titel, bestanden als https-link (werkbestanden staan in Box; hier komt de link). Formules, samentellingen, ID en gemaakt/bewerkt rekent Homebase zelf uit. Tekstkolommen mogen tot 100.000 tekens; is een waarde langer, dan krijg je een fout en wordt er niets opgeslagen. parse: true leest de titel zoals \"+ item toevoegen\" op het bord: een dag (\"morgen\", \"vrijdag 14:00\", \"over 2 weken\") gaat naar de deadlinekolom en @naam (iemand die bij het bord kan) naar de persoonskolom; `values` gaat voor. Dan staat in recognized wat er herkend is (day, time, people). Zonder parse blijft de titel precies zoals je hem geeft.",
    input: z.object({
      databaseId: uuid,
      title: z.string().max(300).optional(),
      values: z.record(z.string(), z.unknown()).optional(),
      parse: z.boolean().optional().describe("Lees een dag en @naam uit de titel (standaard false)"),
    }),
    write: true,
    run: async (user, i) => {
      const values = await rowProps(i.databaseId, user, i.values);
      const gelezen = i.parse && i.title?.trim() ? await leesItem(user, i.databaseId, i.title) : null;
      const row = await dbs.createRow(user, i.databaseId, { title: gelezen?.title ?? i.title, props: gelezen ? { ...gelezen.props, ...values } : values });
      return { ...row, ...(gelezen ? { recognized: gelezen.recognized } : {}), ...(await newItemHints(user, i.databaseId, row)) };
    },
  }),
  tool({
    name: "add_subitem",
    description: "Voeg een subitem toe onder een item van een bord (zoals in Monday). De eerste keer zet dit de subitems aan: die krijgen eigen kolommen (Eigenaar, Status en Deadline) en de bestaande kolommen gaan bij de items horen. Per kolom zie je in get_database bij `level` of hij bij de items (item), de subitems (subitem) of allebei (leeg) hoort. `values` zoals bij add_row.",
    input: z.object({ parentId: uuid, title: z.string().max(300).optional(), values: z.record(z.string(), z.unknown()).optional() }),
    write: true,
    run: async (user, i) => {
      const parent = await access.getPageAccess(user, i.parentId);
      const props = parent.page.parentId && i.values ? await rowProps(parent.page.parentId, user, i.values) : undefined;
      return dbs.addSubitem(user, i.parentId, { title: i.title, props });
    },
  }),
  tool({
    name: "add_rows",
    description: "Voeg veel items tegelijk toe (tot 200), bijvoorbeeld bij een overstap uit Excel. Elke item is { title, values } zoals bij add_row. Eerst worden alle items gecontroleerd; klopt er één niet, dan wordt er niets toegevoegd en krijg je per item de fout. Sjablonen worden niet toegepast. Geeft batchId terug: revert_activity met die batchId haalt alle toegevoegde items in één keer weer weg.",
    input: z.object({
      databaseId: uuid,
      rows: z.array(z.object({ title: z.string().max(300).optional(), values: z.record(z.string(), z.unknown()).optional() })).min(1).max(200),
    }),
    write: true,
    run: async (user, i) => {
      const resolve = await propResolver(i.databaseId, user, i.rows.map(row => row.values));
      const errors: { index: number; title?: string; error: string }[] = [];
      const prepared = i.rows.map((r, index) => {
        try {
          return { title: r.title, props: r.values ? resolve(r.values) : undefined };
        } catch (e) {
          errors.push({ index, title: r.title, error: e instanceof Error ? e.message : String(e) });
          return null;
        }
      });
      if (errors.length) throw new AccessError(`Er is niets toegevoegd: ${errors.length} van de ${i.rows.length} items kloppen niet. ${errors.slice(0, 10).map((e) => `Item ${e.index + 1}${e.title ? ` (${e.title})` : ""}: ${e.error}`).join(" · ")}`);
      const created: { id: string; title: string }[] = [];
      // Besluit 13: samen één bulkactie, in één keer terug te draaien met revert_activity en batchId.
      const { withActivityBatch } = await import("@/lib/activity-batch");
      return withActivityBatch(async (batchId) => {
        for (const [index, r] of prepared.entries()) {
          try {
            const row = await dbs.createRow(user, i.databaseId, r!);
            created.push({ id: row.id, title: row.title });
          } catch (e) {
            // Halverwege mis (bijvoorbeeld rechten veranderd): zeg precies wat er wel staat.
            throw new AccessError(`Item ${index + 1} kon niet worden toegevoegd (${e instanceof Error ? e.message : String(e)}). De ${created.length} items ervoor staan er wel (batchId ${batchId}): ${created.map((c) => c.id).join(", ")}`);
          }
        }
        return { added: created.length, rows: created, batchId };
      });
    },
  }),
  tool({
    name: "update_row",
    description: "Wijzig de titel en/of kolommen van een item. Alleen de genoemde kolommen veranderen. Tekstkolommen mogen tot 100.000 tekens; is een waarde langer, dan krijg je een fout en verandert er niets.",
    input: z.object({ rowId: uuid, title: z.string().max(300).optional(), values: z.record(z.string(), z.unknown()).optional() }),
    write: true,
    run: async (user, i) => {
      const a = await access.getPageAccess(user, i.rowId);
      if (a.page.kind !== "row" || !a.page.parentId) throw new AccessError("Dit is geen item in een bord.");
      await dbs.updateRow(user, i.rowId, { title: i.title, props: await rowProps(a.page.parentId, user, i.values) });
      return { ok: true };
    },
  }),
  tool({
    name: "update_rows",
    description: "Meerdere items van één bord in één keer aanpassen (zoals meerdere items selecteren op een bord): dezelfde kolommen krijgen bij elk item dezelfde waarde, op kolomnaam zoals bij update_row. Ook om items naar een andere groep te zetten (het groepveld). Een item die je niet mag aanpassen, wordt overgeslagen en staat in skipped. Hoogstens 200 items. Geeft batchId terug: revert_activity met die batchId draait de hele wijziging in één keer terug.",
    input: z.object({ databaseId: uuid, rowIds: z.array(uuid).min(1).max(200), values: z.record(z.string(), z.unknown()) }),
    write: true,
    run: async (user, i) => {
      const props = await rowProps(i.databaseId, user, i.values);
      const skipped: { rowId: string; reason: string }[] = [];
      let updated = 0;
      // Besluit 13: samen één bulkactie, in één keer terug te draaien met revert_activity en batchId.
      const { withActivityBatch } = await import("@/lib/activity-batch");
      return withActivityBatch(async (batchId) => {
        for (const rowId of [...new Set(i.rowIds)]) {
          try {
            const a = await access.getPageAccess(user, rowId);
            if (a.page.kind !== "row" || a.page.parentId !== i.databaseId) throw new AccessError("Dit item hoort niet bij dit bord.");
            await dbs.updateRow(user, rowId, { props });
            updated++;
          } catch (e) {
            if (!(e instanceof AccessError)) throw e;
            skipped.push({ rowId, reason: e.message });
          }
        }
        return { updated, skipped, batchId };
      });
    },
  }),
  tool({
    name: "delete_row",
    description: "Verwijder een item (gaat naar de prullenbak).",
    input: z.object({ rowId: uuid }),
    write: true,
    run: async (user, { rowId }) => (await dbs.deleteRow(user, rowId), { ok: true }),
  }),
  tool({
    name: "move_row",
    description: "Zet een item vóór een ander item (of achteraan met beforeRowId null).",
    input: z.object({ rowId: uuid, beforeRowId: uuid.nullable() }),
    write: true,
    run: async (user, i) => (await dbs.moveRow(user, i.rowId, i.beforeRowId), { ok: true }),
  }),

  // --- Borden: rechten per kolom en groep -----------------------------------------------------
  tool({
    name: "get_board_permissions",
    description:
      "De rechten binnen een bord: per kolom of groep wie hem ziet (viewers) en wie hem aanpast (editors); null = iedereen met toegang tot het bord. Plus wie het bord kan openen. Alleen voor wie volledige toegang tot het bord heeft.",
    input: z.object({ boardId: uuid }),
    write: false,
    run: async (user, { boardId }) => (await import("@/lib/boards")).getBoardRules(user, boardId),
  }),
  tool({
    name: "set_board_permission",
    description:
      "Scherm een kolom of groep van een bord af. viewers = wie hem mag zien, editors = wie hem mag aanpassen (collega's op id, e-mail of naam). Laat een lijst weg of geef null voor \"iedereen met toegang tot het bord\"; beide null haalt de beperking weg. Wie volledige toegang tot het bord heeft, ziet en bewerkt altijd alles. Wat iemand niet mag zien, krijgt hij nergens (app, API, zoeken, Notities & taken). Alleen voor wie volledige toegang tot het bord heeft.",
    input: z.object({
      boardId: uuid,
      targetType: z.enum(["column", "group"]),
      target: z.string().min(1).describe("Id of naam van de kolom, of van de groep"),
      viewers: z.array(person).max(200).nullable().optional(),
      editors: z.array(person).max(200).nullable().optional(),
    }),
    write: true,
    run: async (user, i) => {
      const data = await dbs.getDatabaseInfo(user, i.boardId);
      if (!data.schema.board) throw new AccessError("Dit is geen bord.");
      const n = i.target.trim().toLowerCase();
      const list =
        i.targetType === "column"
          ? data.schema.properties
          : (data.schema.properties.find((p) => p.id === data.schema.board!.groupProperty)?.options ?? []);
      const hit = list.find((x) => x.id === i.target) ?? list.find((x) => x.name.toLowerCase() === n);
      if (!hit) throw new AccessError(`${i.targetType === "column" ? "Kolom" : "Groep"} "${i.target}" niet gevonden.`);
      const ids = await colleagueIds([...(i.viewers ?? []), ...(i.editors ?? [])]);
      return (await import("@/lib/boards")).setBoardRule(user, i.boardId, {
        targetType: i.targetType,
        targetId: hit.id,
        viewers: i.viewers ? ids.slice(0, i.viewers.length) : null,
        editors: i.editors ? ids.slice(i.viewers?.length ?? 0) : null,
      });
    },
  }),

  // --- Borden: automatiseringen ---------------------------------------------------------------
  tool({
    name: "list_board_automations",
    description:
      "De automatiseringen van een bord, met een zin per automatisering (zoals in Monday), aan/uit, wie hem maakte, hoe vaak hij draaide en de laatste fout. Automatiseringen die kolommen of groepen gebruiken die jij niet mag zien, worden alleen geteld (hidden).",
    input: z.object({ boardId: uuid }),
    write: false,
    run: async (user, { boardId }) => {
      const { listAutomations } = await import("@/lib/automations");
      return listAutomations(user, boardId, { sentences: true });
    },
  }),
  tool({
    name: "list_automation_recipes",
    description:
      "Recepten voor automatiseringen: kant-en-klare regels (zoals 'als alle subitems klaar zijn, zet het item op klaar'). Zonder boardId de hele galerij; met boardId alleen de recepten die op dat bord passen, met de kolommen van dat bord in de zin en active: true als hij er al aan staat. needsInput: er moet nog een link in (Teams, webhook); maak die met save_board_automation.",
    input: z.object({ boardId: uuid.optional() }),
    write: false,
    run: async (user, i) => {
      if (!i.boardId) {
        const { RECIPE_CATALOG, CATEGORY_LABELS } = await import("@/lib/automation-recipes");
        return { recipes: RECIPE_CATALOG.map((r) => ({ ...r, category: CATEGORY_LABELS[r.category] })) };
      }
      return (await import("@/lib/automations")).boardRecipes(user, i.boardId);
    },
  }),
  tool({
    name: "add_automation_recipe",
    description: "Zet een recept (id uit list_automation_recipes) aan op een bord. Het draait daarna met jouw rechten, net als een automatisering die je zelf bouwt. Kan niet bij recepten met needsInput of als hij er al aan staat.",
    input: z.object({ boardId: uuid, recipeId: z.string().min(1).max(60) }),
    write: true,
    run: async (user, i) => (await import("@/lib/automations")).addRecipe(user, i.boardId, i.recipeId),
  }),
  tool({
    name: "check_automation_conflicts",
    description: "Vergelijk een concept met de zichtbare statusregels op dit bord. Toont per mogelijke lus de twee stappen. Dezelfde invoer als save_board_automation.",
    input: automationSpec,
    write: false,
    run: checkConflicts,
  }),
  tool({
    name: "save_board_automation",
    description: [
      "Maak (zonder automationId) of wijzig een automatisering op een bord: als <trigger>, en alleen als <conditions>, dan <actions>. Gebruik de id's van kolommen, groepen (keuzes van de kolom Groep) en opties uit get_database. De automatisering draait met jouw rechten.",
      "trigger.type: itemCreated | columnChanged {column, from?, to?} (from/to = optie-id, \"true\" voor aangevinkt of \"\" voor leeg) | groupChanged {to?} | personAssigned {column, person?} | nameChanged | itemDeleted | dateArrives {column, offsetDays (negatief = dagen ervoor), time \"HH:MM\"} | recurring {every: day|weekday|week|month, weekday? 1-7, monthDay? 1-31 (31 = laatste), time, perItem?} | button {label} | updateAdded (nieuwe update van iemand, geen antwoord) | formSubmitted (item via een formulier) | subitemsDone (laatste open subitem klaar; draait op het hoofditem, alleen level item) | dependencyDone (alles in de kolom Wacht op is klaar; draait op het wachtende item).",
      "conditions: [{property (kolom-id of \"title\"), op (is, isNot, contains, notContains, isEmpty, isNotEmpty, eq, gt, lt, checked, unchecked, today, overdue, next7, thisWeek, notDone, done), value?}].",
      "actions (1 tot 10): setValue {column, value} | clear {column} | setDate {column, days} (vandaag + days) | shiftDate {column, days} | increment {column, by} | moveToGroup {group} | assign {column, who: creator|actor|users, users?, mode: add|replace} | notify {to, message} | email {to, subject, message} | createItem {boardId?, group?, name, copyValues?} | teams {url (link van een Teams-workflow \"Post to a channel when a webhook request is received\"), channel? (naam, alleen voor jezelf), message} | duplicate {group?} | delete | addUpdate {text} | rename {name} | complete (status naar Klaar) | todo {to, title, dateColumn? (datumkolom-id), days? (vandaag + days)} (to-do in de Notities van de ontvangers, met een link naar het item) | meeting {to, dateColumn, title, minutes? (duur bij een begintijd, standaard 30), message} (uitnodiging voor Outlook per mail) | webhook {url (https op internet), secret? (ondertekent met X-Homebase-Signature), message?} (POST met JSON). to = {users: [id], columns: [persoonskolom-id], creator?, actor?}.",
      "In teksten: {item}, {bord}, {groep}, {wie}, {datum}, {link}, {kolom:Naam}. Bij recurring zonder perItem en bij itemDeleted kan alleen notify, email, teams, todo, webhook of createItem.",
      "Subitems: level \"subitem\" laat de automatisering op subitems draaien (trigger- en voorwaardekolommen van de subitems). Een voorwaarde met on: \"parent\" kijkt naar het hoofditem; de acties setValue, clear, setDate, moveToGroup, archive, addUpdate en complete met on: \"parent\" passen het hoofditem aan.",
    ].join(" "),
    input: automationSpec,
    write: true,
    run: async (user, i) => {
      const conflicts = await checkConflicts(user, i);
      const saved = await (await import("@/lib/automations")).saveAutomation(user, i.boardId, i.automation, i.automationId);
      return conflicts.length ? { ...saved, conflicts } : saved;
    },
  }),
  tool({
    name: "set_board_automation_enabled",
    description: "Zet een automatisering aan of uit. Aanzetten door iemand anders dan de maker neemt hem over (hij draait dan met jouw rechten).",
    input: z.object({ automationId: uuid, enabled: z.boolean() }),
    write: true,
    run: async (user, i) => (await (await import("@/lib/automations")).setAutomationEnabled(user, i.automationId, i.enabled), { ok: true }),
  }),
  tool({
    name: "delete_board_automation",
    description: "Verwijder een automatisering (met zijn logboek). Mag de maker, of wie volledige toegang tot het bord heeft.",
    input: z.object({ automationId: uuid }),
    write: true,
    run: async (user, i) => ({ ok: true, undo: (await (await import("@/lib/automations")).deleteAutomation(user, i.automationId)).bon }),
  }),
  tool({
    name: "get_board_automation_log",
    description: "Wat een automatisering de laatste 50 keer deed: gelukt, mislukt (met reden) of overgeslagen, bij welk item.",
    input: z.object({ automationId: uuid }),
    write: false,
    run: async (user, i) => (await import("@/lib/automations")).automationLog(user, i.automationId),
  }),
  tool({
    name: "run_board_automation_now",
    description: "Probeer een automatisering met een tijd (dateArrives of recurring) nu meteen uit, zonder op het tijdstip te wachten.",
    input: z.object({ automationId: uuid }),
    write: true,
    run: async (user, i) => (await import("@/lib/automations")).runAutomationNow(user, i.automationId),
  }),
  tool({
    name: "press_board_button",
    description: "Druk op een knop (automatisering met trigger button) voor één item. De knoppen van een bord staan in get_database onder board.yourRights.buttons.",
    input: z.object({ automationId: uuid, rowId: uuid }),
    write: true,
    run: async (user, i) => (await import("@/lib/automations")).runButton(user, i.automationId, i.rowId),
  }),

  // --- Mijn taken ------------------------------------------------------------------------------
  tool({
    name: "my_tasks",
    description: "Je openstaande taken, zoals op het scherm Mijn werk: taken in je Notities, je To Do en Kalender en taken (oudere werkplekken), en taken van borden en gedeelde borden waar je bij staat. source: own, notes of assigned. waitingItems vermeldt directe opvolgers met zichtbare eigenaren en otherBlockers als er nog een ander item openstaat. Een eigen to-do bij een item op een bord heeft forItemId en forItemTitle. Alleen als het is ingesteld: listId (de lijst van een eigen to-do), priority (1 laag, 2 middel, 3 hoog) en repeat (RRULE) bij je eigen to-do's, en reminder (jouw eigen herinnering). addedAt staat er alleen bij wat de afgelopen vier dagen bij je kwam: het moment waarop het gemaakt of aan je toegewezen werd. Aanpassen: update_note, reschedule_task en set_reminder. Voor notities, lijsten en filters: list_notes.",
    input: z.object({}),
    write: false,
    run: async (user) => dbs.myTasks(user, { withImpact: true }),
  }),
  tool({
    name: "my_finished_tasks",
    description:
      "Wat je afrondde, zoals de tabbladen Vandaag klaar en Afgelopen 14 dagen op Mijn werk: items waar je bij staat met een status in de groep Klaar (zoals Live of Afgerond; Geannuleerd telt niet) en afgevinkte to-do's. Nieuwste eerst, met finishedAt (tijdstip) en finishedDay (dag, Nederlandse tijd). days: hoeveel dagen terug (standaard 14, hoogstens 60).",
    input: z.object({ days: z.number().int().min(1).max(60).optional() }),
    write: false,
    run: async (user, i) => dbs.myFinishedWork(user, i.days ?? 14),
  }),
  tool({
    name: "get_calendar_feed",
    description:
      "Je persoonlijke agendalink (ICS) om Mijn werk in Outlook te abonneren: open to-do's en items met een datum, met titel. Alleen-lezen. Geeft url (of null als je er nog geen hebt) en lastUsedAt. Maken of vervangen: reset_calendar_feed.",
    input: z.object({}),
    write: false,
    run: async (user) => {
      const feed = await (await import("@/lib/agenda-feed")).getCalendarFeed(user);
      return feed ? { url: feed.url, createdAt: feed.createdAt, lastUsedAt: feed.lastUsedAt } : { url: null };
    },
  }),
  tool({
    name: "reset_calendar_feed",
    description:
      "Maak je agendalink (ICS) voor Outlook, of een nieuwe (de oude werkt dan meteen niet meer). Met remove: true zet je de link uit. Deel de link niet: wie hem heeft, ziet de titels van je werk.",
    input: z.object({ remove: z.boolean().optional() }),
    write: true,
    run: async (user, i) => {
      const feed = await import("@/lib/agenda-feed");
      if (i.remove) return (await feed.removeCalendarFeed(user), { url: null });
      return feed.resetCalendarFeed(user);
    },
  }),
  tool({
    name: "quick_capture",
    description:
      "Bewaar tekst, een link of een screenshot als privénotitie (note), to-do (todo) of zichtbare update op een item (item met itemId). imageBase64 is een PNG, JPEG of WebP zonder voorvoegsel. Net als in de app leest de eerste regel datums (\"morgen\", \"vrijdag\", \"12 dec\", \"3-1\", \"eind van de week\", \"over 2 weken\"), een tijd (\"morgen 14:00\", \"om 14 uur\"), herhaling (\"elke maandag\") en prioriteit (\"!hoog\", \"!!\"): met een datum wordt het een to-do op die dag, ook als je note kiest; bij todo telt ook de prioriteit, en een tijd zonder dag is vandaag (of morgen als hij al voorbij is). parse: false bewaart de tekst precies zoals hij is; literal: [\"morgen\"] laat alleen die stukken tekst. Met boardId (en eventueel assignees) wordt het een item op dat bord: daar telt alleen een datum, de rest van de tekst komt in het item, en wie niet bij het bord kan geeft een fout. Het antwoord geeft kind (note, todo of item) en recognized (day en priority, of null; time en repeat alleen als ze herkend zijn).",
    input: captureInput,
    write: true,
    run: (user, input) => capture(user, input),
  }),
  tool({
    name: "add_task",
    description:
      "Zet snel een taak erbij, eventueel op een dag: in je To Do als je die nog hebt, anders in de eerste takenlijst van je Notities. Met itemId hoort de to-do bij dat item op een bord (alleen jij ziet hem; op het bord verandert niets). myDay: true zet een to-do zonder day ook op Mijn dag, zoals de invoer op Mijn werk doet. De titel wordt niet ontleed, tenzij je parse: true geeft: dan leest hij \"morgen 14:00\", \"over 2 weken\", \"elke maandag\" en \"!hoog\" uit de titel (day gaat voor) en zegt recognized wat er herkend is (day, priority, en time en repeat als ze er zijn). Meer mogelijkheden (lijst, prioriteit, herinnering, herhalen): add_note.",
    input: z.object({
      title: z.string().min(1).max(300),
      day: day.optional(),
      itemId: uuid.optional().describe("Item op een bord waar deze to-do bij hoort"),
      myDay: z.boolean().optional().describe("Zonder day: zet de to-do ook op Mijn dag (vandaag)"),
      parse: z.boolean().optional().describe("Lees datum, tijd, herhaling en prioriteit uit de titel (standaard false)"),
    }),
    write: true,
    run: async (user, i) => {
      const notes = await import("@/lib/notes");
      const gelezen = i.parse ? await leesTitel(i.title.trim()) : null;
      const title = gelezen?.titel ?? i.title.trim();
      const when = i.day ?? gelezen?.deadline ?? null;
      const extra = { priority: gelezen?.prioriteit ?? undefined, repeat: gelezen?.herhaling };
      const recognized = gelezen ? { recognized: gelezen.recognized } : {};
      if (i.itemId) {
        const r = await notes.addTodoForItem(user, i.itemId, title, when, extra);
        return { ok: true, id: r.id, item: r.item, ...recognized };
      }
      const r = await notes.quickAddTask(user, title, when, undefined, extra.priority, extra.repeat);
      if (i.myDay && !when) {
        const plan = await (await import("@/lib/day-plan")).addToDayPlan(user, r.id);
        return { ok: true, id: r.id, myDay: plan.ids.includes(r.id), ...recognized };
      }
      return { ok: true, id: r.id, ...recognized };
    },
  }),
  tool({
    name: "set_todo_item",
    description:
      "Zet een eigen to-do (uit je Notities of To Do) bij een item op een bord, of haal hem eraf met itemId null. De koppeling staat op je to-do: alleen jij ziet hem, op het bord verandert niets. Items zoeken: find_items_for_todo.",
    input: z.object({ todoId: uuid, itemId: uuid.nullable() }),
    write: true,
    run: async (user, i) => ({ ok: true, ...(await (await import("@/lib/notes")).setTodoItem(user, i.todoId, i.itemId)) }),
  }),
  tool({
    name: "find_items_for_todo",
    description:
      "Items op borden waar je een eigen to-do bij kunt zetten: zoeken op naam (query), of zonder query de items die aan jou zijn toegewezen. Per item id, title en board.",
    input: z.object({ query: z.string().max(200).optional() }),
    write: false,
    run: async (user, i) => (await import("@/lib/notes")).itemsForTodo(user, i.query ?? ""),
  }),
  tool({
    name: "complete_task",
    description: "Vink een taak af: status naar Klaar, of Klaar in je Notities. Een herhalende taak schuift door naar de volgende keer. Bij een item met meer eigenaren of open subitems staat in note wat dat betekent (Klaar voor iedereen; subitems blijven open). Heeft de status meer opties voor klaar (zoals Live en Volledig afgerond), kies er dan een met status (naam of id); zonder status wordt het de eerste. Met status kun je ook een gesloten status kiezen, zoals Geannuleerd. Archiveren gaat met archive_item.",
    input: z.object({ rowId: uuid, status: z.string().max(200).optional().describe("Welke klaar-status (of gesloten status, zoals Geannuleerd), als het bord er meer heeft") }),
    write: true,
    run: async (user, { rowId, status }) => {
      const { completionWarnings, completionMessage } = await import("@/lib/completion");
      const note = completionMessage(await completionWarnings(user, rowId));
      await dbs.completeTask(user, rowId, status);
      return { ok: true, ...(note ? { note } : {}) };
    },
  }),
  tool({
    name: "reopen_task",
    description: "Zet een afgeronde taak weer open: een to-do uit je Notities, of een item op een bord. Een item krijgt de status van vóór het afronden terug, of anders de eerste status in de groep Te doen. was = de status-id die het had (null bij een vinkje). Wat je afrondde, vind je met my_finished_tasks.",
    input: z.object({ rowId: uuid }),
    write: true,
    run: async (user, { rowId }) => (await import("@/lib/notes")).reopenTask(user, rowId),
  }),
  tool({
    name: "get_day_plan",
    description: "Mijn dag: de eigen lijst van de gebruiker voor vandaag (bovenaan Mijn werk), in zijn of haar volgorde. waitingItems toont welke items wachten en of ze nog andere blokkades hebben. Dit verandert geen deadlines. fromEarlier = wat er op een eerdere lijst stond en nog niet af is (de gebruiker kan dat overnemen).",
    input: z.object({}),
    write: false,
    run: async (user) => (await import("@/lib/day-plan")).dayPlanView(user),
  }),
  tool({
    name: "get_day_proposal",
    description: "Dagstart (Homebase Labs): een voorstel voor wat de gebruiker vandaag doet, met bij elk punt de reden: question (een collega wacht op antwoord), today (deadline vandaag), reminder (de gebruiker noemde deze dag), carried (stond op een eerdere Mijn dag), doing (al mee bezig) of late (te laat). items = hoogstens vijf, rest = wat er vandaag ook kan, late = hoeveel er te laat is. Alleen lezen. Overnemen doe je met set_day_plan: neem dan ook de ids mee die er al op staan (get_day_plan).",
    input: z.object({}),
    write: false,
    run: async (user) => (await import("@/lib/day-proposal")).dayProposalView(user),
  }),
  tool({
    name: "set_day_plan",
    description: "Zet de lijst Mijn dag voor vandaag: ids = items en to-do's uit my_tasks, in de gewenste volgorde (maximaal 50; wat niet in Mijn werk staat valt eraf). De volledige lijst vervangt de oude; een lege lijst maakt hem leeg. De deadlines veranderen niet (verzetten doe je met reschedule_task).",
    input: z.object({ ids: z.array(uuid).max(50) }),
    write: true,
    run: async (user, i) => {
      const dp = await import("@/lib/day-plan");
      await dp.setDayPlan(user, i.ids);
      return dp.dayPlanView(user);
    },
  }),
  tool({
    name: "reschedule_task",
    description: "Verzet een taak (to-do of item) naar een andere dag. Dit zet altijd het echte deadlineveld: bij notities Deadline, op een bord de deadlinekolom (op een bord verandert hij dus voor iedereen).",
    input: z.object({ rowId: uuid, day }),
    write: true,
    run: async (user, i) => (await dbs.rescheduleTask(user, i.rowId, i.day), { ok: true }),
  }),

  tool({
    name: "follow_page",
    description: "Volg een pagina of item (following: true) of stop met volgen (false). Volgers krijgen een melding bij elke update en bij wijzigingen in de kolommen.",
    input: z.object({ pageId: uuid, following: z.boolean().optional().describe("Standaard true") }),
    write: true,
    run: async (user, { pageId, following }) => (await import("@/lib/follows")).setFollow(user, pageId, following ?? true),
  }),

  tool({
    name: "follow_board",
    description: "Stel in hoe je een bord volgt (4.5): all = een melding bij elke update en wijziging op elk item, mentions = alleen als iemand je noemt of ergens bij zet (de standaard), none = geen meldingen over dit bord, behalve als iemand je persoonlijk met @ noemt. Zonder level: geeft de huidige stand.",
    input: z.object({ boardId: uuid, level: z.enum(["all", "mentions", "none"]).optional() }),
    write: true,
    run: async (user, { boardId, level }) => {
      const lib = await import("@/lib/follows");
      if (level) return lib.setBoardFollow(user, boardId, level);
      await (await import("@/lib/access")).getPageAccess(user, boardId);
      return { level: await lib.boardFollowLevel(user.id, boardId) };
    },
  }),

  tool({
    name: "get_backlinks",
    description: "Pagina's die naar deze pagina verwijzen: met een @-verwijzing of link in hun tekst, of items met een relatie ernaar. Bij hoogstens drie verwijzingen staat in `zin` de regel waarin je genoemd wordt. Alleen wat je zelf kunt openen.",
    input: z.object({ pageId: uuid }),
    write: false,
    run: async (user, { pageId }) => {
      const { getBacklinks, metZinnen } = await import("@/lib/backlinks");
      return { links: await metZinnen(await getBacklinks(user, pageId), pageId) };
    },
  }),
  tool({
    name: "get_page_links",
    description: "Koppelingen van een notitie, taak, item of pagina: wat erbij hoort, in beide richtingen (direction uit = deze pagina verwijst ernaar, in = die verwijst hiernaar, beide). Een koppeling is een @-verwijzing in de tekst. Alleen wat je zelf kunt openen.",
    input: z.object({ pageId: uuid }),
    write: false,
    run: async (user, { pageId }) => ({ links: await (await import("@/lib/page-links")).getPageLinks(user, pageId) }),
  }),
  tool({
    name: "link_pages",
    description: "Koppel twee notities, taken, items of pagina's aan elkaar, zoals de knop Koppelen in Notities & taken: onderaan de tekst van pageId komt een @-verwijzing naar targetId (een taak of item als live chip). Bestaat de koppeling al, dan verandert er niets. Met unlink: true gaan de verwijzingen naar elkaar weer uit de tekst, in beide richtingen. Je moet pageId kunnen bewerken en targetId kunnen openen.",
    input: z.object({ pageId: uuid, targetId: uuid, unlink: z.boolean().optional() }),
    write: true,
    run: async (user, { pageId, targetId, unlink }) => {
      const m = await import("@/lib/page-links");
      return unlink ? m.unlinkPages(user, pageId, targetId) : m.linkPages(user, pageId, targetId);
    },
  }),

  // --- Sjablonen voor rijen ---------------------------------------------------------------------
  tool({
    name: "save_row_as_template",
    description: "Bewaar een item (met zijn kolommen en de tekst op zijn pagina) als sjabloon in zijn bord. De sjablonen staan in get_database onder templates. `title` is de naam die nieuwe items krijgen (standaard de naam van het item); daarin wordt {datum} vervangen door de datum van vandaag. Met default: true wordt het het standaardsjabloon: elke nieuwe item die iemand in de app maakt, begint ermee.",
    input: z.object({ rowId: uuid, name: z.string().min(1).max(100), title: z.string().max(300).optional(), default: z.boolean().optional() }),
    write: true,
    run: async (user, i) => (await import("@/lib/row-templates")).saveRowAsTemplate(user, i.rowId, i.name, { title: i.title, isDefault: i.default }),
  }),
  tool({
    name: "update_row_template",
    description: "Pas een sjabloon aan: naam, titel voor nieuwe items ({datum} = vandaag), standaardwaarden (values, op kolomnaam zoals bij add_row; vervangt alle waarden van het sjabloon) of default (true = standaardsjabloon, false = niet meer). De tekst van een sjabloon verander je door er een item van te maken, die aan te passen en opnieuw te bewaren.",
    input: z.object({
      databaseId: uuid,
      templateId: z.string().min(1).max(40),
      name: z.string().min(1).max(100).optional(),
      title: z.string().max(300).optional(),
      values: z.record(z.string(), z.unknown()).optional(),
      default: z.boolean().optional(),
    }),
    write: true,
    run: async (user, i) =>
      (await import("@/lib/row-templates")).updateTemplate(user, i.databaseId, i.templateId, {
        name: i.name,
        title: i.title,
        props: await rowProps(i.databaseId, user, i.values),
        isDefault: i.default,
      }),
  }),
  tool({
    name: "add_row_from_template",
    description: "Maak een nieuw item uit een sjabloon van het bord (kolommen en tekst). Zonder templateId: het standaardsjabloon. Met title en values (op kolomnaam, zoals bij add_row) overschrijf je de naam en waarden van het sjabloon.",
    input: z.object({
      databaseId: uuid,
      templateId: z.string().min(1).max(40).optional(),
      title: z.string().max(300).optional(),
      values: z.record(z.string(), z.unknown()).optional(),
      /** Oude naam van `values`, op veld-id. */
      props: z.record(z.string(), z.unknown()).optional(),
    }),
    write: true,
    run: async (user, i) => {
      const extra = { ...(i.props ?? {}), ...((await rowProps(i.databaseId, user, i.values)) ?? {}) };
      const row = await (await import("@/lib/row-templates")).createFromTemplate(user, i.databaseId, i.templateId, extra, i.title);
      return { id: row.id, title: row.title };
    },
  }),
  tool({
    name: "delete_row_template",
    description: "Verwijder een sjabloon uit een bord.",
    input: z.object({ databaseId: uuid, templateId: z.string().min(1).max(40) }),
    write: true,
    run: async (user, i) => {
      const { bon } = await (await import("@/lib/row-templates")).deleteTemplate(user, i.databaseId, i.templateId);
      // Een sjabloon met een lange tekst geeft een lange bon: die niet in het antwoord zetten.
      return { ok: true, undo: bon && bon.length <= 20_000 ? bon : null };
    },
  }),

  tool({
    name: "export_page",
    description: "Een pagina als één Markdown-document, met subpages: true ook alle subpagina's en borden eronder (bijvoorbeeld een stageverslag). In de app kan het ook als PDF of Word.",
    input: z.object({ pageId: uuid, subpages: z.boolean().optional() }),
    write: false,
    run: async (user, { pageId, subpages }) => {
      const { buildExport, exportMarkdown } = await import("@/lib/export");
      const exp = await buildExport(user, pageId, { subpages: subpages ?? false });
      return { title: exp.title, pages: exp.sections.length, truncated: exp.truncated, markdown: exportMarkdown(exp) };
    },
  }),
  tool({
    name: "get_onboarding",
    description: "De startchecklist voor nieuwe collega's (titel, uitleg, stappen, aan of uit). Een nieuw account krijgt de stappen als to-do's, verdeeld over de eerste werkweek; 'Dag 2: ...' voor een stap kiest de dag zelf. Aanpassen kan een beheerder met set_onboarding.",
    input: z.object({}),
    write: false,
    run: async () => (await import("@/lib/onboarding")).getOnboarding(),
  }),
  tool({
    name: "set_onboarding",
    description: "Pas de startchecklist voor nieuwe collega's aan (alleen beheerders).",
    input: z.object({ enabled: z.boolean(), title: z.string().min(1).max(120), intro: z.string().max(500), items: z.array(z.string().min(1).max(200)).max(40) }),
    write: true,
    adminOnly: true,
    run: async (user, i) => (await import("@/lib/onboarding")).setOnboarding(user, i),
  }),

  // --- Urenregistratie --------------------------------------------------------------------------
  tool({
    name: "start_timer",
    description: "Start je timer op een item (voor de tijdregistratie). Een andere lopende timer van jou stopt eerst.",
    input: z.object({ rowId: uuid }),
    write: true,
    run: async (user, { rowId }) => (await import("@/lib/time-tracking")).startTimer(user, rowId),
  }),
  tool({
    name: "stop_timer",
    description: "Stop je lopende timer (op dit item, of zonder rowId: waar hij ook loopt).",
    input: z.object({ rowId: uuid.optional() }),
    write: true,
    run: async (user, { rowId }) => (await import("@/lib/time-tracking")).stopTimer(user, rowId),
  }),
  tool({
    name: "log_time",
    description: "Vul achteraf tijd in op een item: aantal minuten op een dag.",
    input: z.object({ rowId: uuid, minutes: z.number().int().min(1).max(1440), day, note: z.string().max(300).optional() }),
    write: true,
    run: async (user, i) => (await import("@/lib/time-tracking")).logTime(user, i.rowId, { minutes: i.minutes, day: i.day, note: i.note }),
  }),
  tool({
    name: "my_hours",
    description: "Je eigen uren van een week (maandag t/m zondag): registraties per item, totaal en per dag. Zonder week: deze week.",
    input: z.object({ week: day.optional().describe("Een dag in de week") }),
    write: false,
    run: async (user, { week }) => {
      const { weekStart } = await import("@/lib/db-model");
      const start = weekStart(week ?? new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" }));
      return { weekStart: start, ...(await (await import("@/lib/time-tracking")).myWeek(user, start)) };
    },
  }),

  // --- Focus (pomodoro) --------------------------------------------------------------------------
  tool({
    name: "get_focus",
    description:
      "Je focus (pomodoro, zoals in TickTick): wat er loopt of klaarstaat (fase, resterende tijd, taak), je cijfers (pomo's en focustijd vandaag en totaal, dagdoel) en je focusinstellingen. Een pomo is 25 minuten focus; 50 minuten telt als 2.",
    input: z.object({}),
    write: false,
    run: async (user) => focusView(await (await import("@/lib/focus")).getFocus(user)),
  }),
  tool({
    name: "start_focus",
    description:
      "Start een focus (of wat klaarstaat, zoals de pauze na een focus). mode stopwatch telt op in plaats van af. minutes: eenmalig een andere lengte (5 tot 180). taskId: de taak of notitie waaraan je werkt (alleen zolang de focus loopt; focustijd wordt nooit per taak bewaard). Er mag niets anders lopen.",
    input: z.object({ mode: z.enum(["pomo", "stopwatch"]).optional(), minutes: z.number().int().min(5).max(180).optional(), taskId: uuid.nullable().optional() }),
    write: true,
    run: async (user, i) => focusView(await (await import("@/lib/focus")).startFocus(user, { mode: i.mode, minutes: i.minutes, pageId: i.taskId })),
  }),
  tool({
    name: "pause_focus",
    description: "Zet de lopende focus of pauze even stil (pauzetijd telt niet mee).",
    input: z.object({}),
    write: true,
    run: async (user) => focusView(await (await import("@/lib/focus")).pauseFocus(user)),
  }),
  tool({
    name: "resume_focus",
    description: "Laat een stilgezette focus of pauze verder lopen.",
    input: z.object({}),
    write: true,
    run: async (user) => focusView(await (await import("@/lib/focus")).resumeFocus(user)),
  }),
  tool({
    name: "stop_focus",
    description:
      "Stop de focus, stopwatch of pauze. Vanaf 5 minuten komt de focustijd in je records (een onafgemaakte focus zonder pomo); saved is null als er niets bewaard is.",
    input: z.object({}),
    write: true,
    run: async (user) => {
      const r = await (await import("@/lib/focus")).stopFocus(user);
      return { saved: r.saved, ...focusView(r.focus) };
    },
  }),
  tool({
    name: "skip_break",
    description: "Sla de pauze over (lopend of klaarstaand); daarna staat de volgende focus klaar.",
    input: z.object({}),
    write: true,
    run: async (user) => focusView(await (await import("@/lib/focus")).skipBreak(user)),
  }),
  tool({
    name: "set_focus_task",
    description: "Kies de taak of notitie waaraan je focust (ook terwijl de focus loopt), of null om hem weg te halen. Alleen een geheugensteun bij de timer: focustijd wordt nooit per taak bewaard.",
    input: z.object({ taskId: uuid.nullable() }),
    write: true,
    run: async (user, { taskId }) => focusView(await (await import("@/lib/focus")).setFocusTask(user, taskId)),
  }),
  tool({
    name: "update_focus_settings",
    description:
      "Focusinstellingen aanpassen. preset \"25\" = 25 min focus en 5 min pauze, \"50\" = 50 min en 10 min pauze. Verder: focusMinutes, shortBreakMinutes, longBreakMinutes, longBreakEvery (na zoveel pomo's een lange pauze), autoStartBreak, autoStartFocus, dailyGoal (pomo's, 0 = geen), endSound, ambient (none, klok, regen, ruis), notify, menuBar (desktop-app: timer in de menubalk of taakbalk).",
    input: z.object({
      preset: z.enum(["25", "50"]).optional(),
      focusMinutes: z.number().int().min(5).max(180).optional(),
      shortBreakMinutes: z.number().int().min(1).max(60).optional(),
      longBreakMinutes: z.number().int().min(1).max(90).optional(),
      longBreakEvery: z.number().int().min(1).max(12).optional(),
      autoStartBreak: z.boolean().optional(),
      autoStartFocus: z.boolean().optional(),
      dailyGoal: z.number().int().min(0).max(30).optional(),
      endSound: z.boolean().optional(),
      ambient: z.enum(["none", "klok", "regen", "ruis"]).optional(),
      notify: z.boolean().optional(),
      menuBar: z.boolean().optional(),
    }),
    write: true,
    run: async (user, { preset, ...rest }) => {
      const { FOCUS_PRESETS } = await import("@/lib/focus-model");
      const p = preset ? FOCUS_PRESETS.find((x) => x.key === preset) : undefined;
      const patch = { ...rest, ...(p ? { focusMinutes: p.focusMinutes, shortBreakMinutes: p.shortBreakMinutes } : {}) };
      return focusView(await (await import("@/lib/focus")).saveFocusSettings(user, patch));
    },
  }),
  tool({
    name: "list_focus_records",
    description: "Je focusrecords, nieuwste eerst: start, einde, focustijd en pomo's (zonder taak). before (ISO-tijd) om verder terug te bladeren.",
    input: z.object({ before: z.iso.datetime({ offset: true }).optional(), limit: z.number().int().min(1).max(200).optional() }),
    write: false,
    run: async (user, i) => (await import("@/lib/focus")).listFocusRecords(user, i),
  }),
  tool({
    name: "add_focus_record",
    description:
      "Een focusrecord achteraf toevoegen (vergeten de timer te starten). startedAt en endedAt als ISO-tijd met tijdzone; 5 minuten tot 12 uur, niet in de toekomst en niet over een ander record heen. mode pomo (standaard) geeft een pomo per 25 minuten (afgerond), stopwatch geen. Zonder taak: focustijd wordt nooit per taak bijgehouden.",
    input: z.object({
      startedAt: z.iso.datetime({ offset: true }),
      endedAt: z.iso.datetime({ offset: true }),
      mode: z.enum(["pomo", "stopwatch"]).optional(),
    }),
    write: true,
    run: async (user, i) => {
      const r = await (await import("@/lib/focus")).addFocusRecord(user, { startedAt: i.startedAt, endedAt: i.endedAt, mode: i.mode });
      return { record: r.record, stats: focusView(r.focus).stats };
    },
  }),
  tool({
    name: "get_focus_statistics",
    description:
      "Focusstatistieken zoals de grafieken op /focus, voor een week (maandag t/m zondag), maand of jaar rond een dag (standaard vandaag, Nederlandse tijd): focustijd en pomo's per dag (jaar: per maand), per uur van de dag, en totalen. Nooit per taak of lijst. Tijden in seconden.",
    input: z.object({ range: z.enum(["week", "month", "year"]), day: day.optional() }),
    write: false,
    run: async (user, { range, day: d }) => (await import("@/lib/focus")).focusStatistics(user, range, d),
  }),
  tool({
    name: "delete_focus_record",
    description: "Haal een focusrecord weg (bijvoorbeeld per ongeluk laten lopen). Telt daarna niet meer mee.",
    input: z.object({ id: uuid }),
    write: true,
    run: async (user, { id }) => ({ ok: true, undo: (await (await import("@/lib/focus")).deleteFocusRecord(user, id)).bon }),
  }),

  // --- Formulieren ------------------------------------------------------------------------------
  tool({
    name: "get_form",
    description: "Een formulier van een bord (een weergave van het type form): titel, uitleg en vragen met hun kolom-id, soort, keuzes en of ze verplicht zijn. Formulieren maak en wijzig je met update_database_schema (view.type \"form\", view.form met title, description, questions [{property, label, required}], audience members/everyone, closed).",
    input: z.object({ databaseId: uuid, viewId: z.string().min(1).max(40) }),
    write: false,
    run: async (user, { databaseId, viewId }) => {
      const { people: _people, ...form } = await (await import("@/lib/forms")).getForm(user, databaseId, viewId);
      return form;
    },
  }),
  tool({
    name: "submit_form",
    description: "Vul een formulier in; dat maakt een nieuw item. answers per kolom-id uit get_form (\"title\" voor de naam). Waarden zoals bij add_row: keuzes als optie-id, datums als {start}, personen als lijst van id's.",
    input: z.object({ databaseId: uuid, viewId: z.string().min(1).max(40), answers: z.record(z.string().max(40), z.unknown()) }),
    write: true,
    run: async (user, { databaseId, viewId, answers }) => (await import("@/lib/forms")).submitForm(user, databaseId, viewId, answers),
  }),

  // --- Notities (TickTick-scherm) ---------------------------------------------------------------
  tool({
    name: "list_notes",
    description: "Je notities en persoonlijke taken zoals op het scherm Notities & taken: mappen, lijsten (type note of task, kleur, map, aantal) en items (vastgezet eerst, dan deadline) met een stukje tekst. Standaard je eigen Notities plus je To Do; geef databaseId voor een andere notitiedatabase. list = naam van een lijst of map, een label (#naam), je To Do, of een slimme lijst: Vandaag, Volgende 7 dagen, Postvak In, Vastgezet, Toegewezen aan mij, Gedeeld (notities die collega's met je delen, met sharedBy, en je eigen gedeelde notities, met sharedWith; viaList = de gedeelde lijst waar hij in staat, createdBy = de maker als dat iemand anders is), Voltooid, en van het scherm Notities: Recent (laatst gewijzigde notities, van jou of een collega) en Door mij gedeeld. Bij je eigen Notities komen ook recent, sharedWithMe (per collega, met sharedBy: items zijn notities, pages de pagina's en borden), sharedByMe en sharedLists (hele lijsten die een collega met je deelt, met ref, level en canAdd) mee. list = een ref uit sharedLists geeft de notities uit die lijst; bij je eigen lijsten zegt sharedWith met wie je de lijst deelt. kind: alleen notities (note) of alleen to-do's (task). query zoekt in de titel en de hele tekst; fragment is dan de zin waarin het staat. Items hebben labels (namen); labels geeft de labels met aantallen. Subtaken staan niet los in de lijst maar bij hun hoofdtaak (subtasks, met done en deadline); in Vandaag en Volgende 7 dagen staan ze wel los, met parent. Inhoud lees je met get_page.",
    input: z.object({ databaseId: uuid.optional(), list: z.string().max(100).optional(), query: z.string().max(200).optional(), kind: z.enum(["note", "task"]).optional(), limit: z.number().int().min(1).max(500).optional() }),
    write: false,
    run: async (user, i) => (await import("@/lib/notes")).listNotes(user, i),
  }),
  tool({
    name: "share_note_list",
    description: "Deel een hele notitielijst uit je eigen Notities met een collega (person) of een team waar je lid van bent (team), of wijzig het niveau. Alles in de lijst is dan gedeeld, ook wat er later bij komt; een notitie die je uit de lijst haalt, is niet meer via de lijst gedeeld. read = lezen, comment = reageren, edit = bewerken en zelf notities toevoegen. Volledige toegang kan niet: verwijderen en verder delen blijft bij jou. Takenlijsten kun je niet delen. Van je andere lijsten, labels en mappen ziet je collega niets. Nieuw delen kan alleen als de Labs-functie Lijsten delen voor je aanstaat.",
    input: z.object({ list: z.string().min(1).max(100).describe("Naam (of id) van je lijst"), person: person.optional(), team: z.string().min(1).optional(), level: z.enum(LIJST_LEVELS) }),
    write: true,
    run: async (user, i) => {
      const { deelLijst, eigenLijstOpNaam } = await import("@/lib/lijst-delen");
      const lijst = await eigenLijstOpNaam(user, i.list);
      return { ok: true, list: lijst.name, new: (await deelLijst(user, lijst.id, await lijstOntvanger(user, i), i.level)).nieuw };
    },
  }),
  tool({
    name: "unshare_note_list",
    description: "Stop met het delen van een notitielijst met een collega (person) of een team (team). Notities die je ook los deelde, blijven gedeeld.",
    input: z.object({ list: z.string().min(1).max(100).describe("Naam (of id) van je lijst"), person: person.optional(), team: z.string().min(1).optional() }),
    write: true,
    run: async (user, i) => {
      const { eigenLijstOpNaam, stopLijstDelen } = await import("@/lib/lijst-delen");
      await stopLijstDelen(user, (await eigenLijstOpNaam(user, i.list)).id, await lijstOntvanger(user, i));
      return { ok: true };
    },
  }),
  tool({
    name: "get_note_list_sharing",
    description: "Met wie een notitielijst uit je eigen Notities gedeeld is: collega's (grants) en teams (teamGrants) met hun niveau, plus de collega's (colleagues) en teams (teams) waarmee je nog kunt delen. Lijsten die een collega met jou deelt, staan bij list_notes onder sharedLists.",
    input: z.object({ list: z.string().min(1).max(100).describe("Naam (of id) van je lijst") }),
    write: false,
    run: async (user, i) => {
      const { eigenLijstOpNaam, lijstDeling } = await import("@/lib/lijst-delen");
      return lijstDeling(user, (await eigenLijstOpNaam(user, i.list)).id);
    },
  }),
  tool({
    name: "add_note",
    description: "Maak een notitie of taak, zoals snel toevoegen op het scherm Notities & taken. list = naam van een lijst (in een takenlijst wordt het een taak), je To Do, of leeg/Postvak In. Met deadline (YYYY-MM-DD of YYYY-MM-DDTHH:MM) wordt het een taak. priority: hoog, middel, laag. reminder: moment voor een melding (YYYY-MM-DDTHH:MM), alleen voor jou. repeat maakt er een herhalende taak van (zonder deadline begint hij vandaag). markdown vult de inhoud. template (notulen, briefing, brainstorm) zet de koppen van dat sjabloon in de notitie, als je geen markdown meegeeft; zonder title krijgt de notitie de naam van het sjabloon (notulen met de datum van vandaag). labels: namen van labels (om op onderwerp te ordenen en te filteren); een nieuw label komt erbij. Alleen in je Notities. parentId (id van een taak in je Notities) maakt een subtaak: die komt in dezelfde lijst als de hoofdtaak; een subtaak kan zelf geen subtaken hebben. sharedList (ref uit sharedLists van list_notes) zet de notitie in de lijst van een collega die je mag bewerken: hij staat dan in de Notities van je collega, met jouw naam als maker. Daarbij kun je alleen title, markdown en template meegeven. Afvinken en bijwerken gaat met update_note, zoals elke taak. parse: true leest de titel zoals de invoer op het scherm: datum, tijd, herhaling, prioriteit en #labels (in een notitielijst alleen prioriteit en labels, want daar blijft het een notitie); wat je zelf meegeeft gaat voor, en recognized zegt wat er herkend is. Zonder parse blijft de titel precies zoals je hem geeft.",
    input: z.object({
      title: z.string().min(1).max(300).optional().describe("Verplicht, behalve met template: dan is het de naam van het sjabloon (notulen met de datum van vandaag)"),
      list: z.string().max(100).optional(),
      sharedList: z.string().max(100).optional().describe("Lijst van een collega: ref uit sharedLists van list_notes"),
      labels: z.array(z.string().min(1).max(40)).max(20).optional(),
      parentId: uuid.optional().describe("Maak een subtaak onder deze taak"),
      deadline: dateArg.optional(),
      markdown: z.string().max(1_000_000).optional(),
      template: z.enum(NOTITIE_SJABLONEN).optional(),
      pinned: z.boolean().optional(),
      priority: z.enum(["hoog", "middel", "laag", "geen"]).optional(),
      reminder: dateArg.optional().describe("Wanneer herinneren (melding en eventueel mail); alleen een dag = om 9:00"),
      repeat: z.string().max(120).nullable().optional().describe("Herhaling als regel: FREQ=DAILY|WEEKLY|MONTHLY|YEARLY, met INTERVAL=n, BYDAY=MO,TU,WE,TH,FR,SA,SU (wekelijks) en ;FROM=DONE om vanaf het afvinken te rekenen. null = niet meer herhalen."),
      databaseId: uuid.optional(),
      parse: z.boolean().optional().describe("Lees datum, tijd, herhaling, prioriteit en #labels uit de titel (standaard false)"),
    }),
    write: true,
    run: async (user, { parse, sharedList, ...i }) => {
      const notes = await import("@/lib/notes");
      const title = i.title ?? (i.template && notes.sjabloonTitel(i.template));
      if (!title) throw new ToolError("Geef een titel mee, of kies een sjabloon (template).", 400);
      if (sharedList) {
        const { title: _t, markdown, template, ...rest } = i;
        const teveel = Object.entries(rest).flatMap(([k, v]) => (v === undefined ? [] : [k]));
        if (teveel.length) throw new ToolError(`In de lijst van een collega kun je alleen title, markdown en template meegeven, niet: ${teveel.join(", ")}.`, 400);
        return (await import("@/lib/lijst-delen")).voegToeAanLijst(user, sharedList, { title, markdown: markdown ?? (template && notitieUitSjabloon(template, "").markdown) });
      }
      if (!parse) return notes.addNote(user, { ...i, title });
      const { recognized, ...g } = await leesTitel(title.trim(), await notes.noteReading(user, i));
      const row = await notes.addNote(user, {
        ...i,
        title: g.titel,
        deadline: i.deadline ?? g.deadline ?? undefined,
        priority: i.priority ?? g.prioriteit ?? undefined,
        repeat: i.repeat === undefined ? (g.herhaling ?? undefined) : i.repeat,
        ...(g.labels.length || i.labels ? { labels: [...new Set([...(i.labels ?? []), ...g.labels])] } : {}),
      });
      return { ...row, recognized };
    },
  }),
  tool({
    name: "update_note",
    description: "Werk een notitie of taak bij: done (afvinken of weer openzetten), deadline (null = weghalen), priority (hoog, middel, laag, geen), reminder (moment voor een melding, YYYY-MM-DDTHH:MM; null = weghalen; alleen voor jou, ook op een taak van een bord), repeat (herhaling, zie add_note), list (naam, of null/Postvak In), pinned, title, labels (namen; vervangt de labels, [] haalt ze weg, nieuwe komen erbij). done: true bij een herhalende taak schuift de deadline door naar de volgende keer (en geeft next terug); het afgevinkte exemplaar komt in Voltooid. Werkt ook voor taken in je To Do (daar geen list en pinned).",
    input: z.object({
      id: uuid,
      title: z.string().max(300).optional(),
      done: z.boolean().optional(),
      deadline: dateArg.nullable().optional(),
      list: z.string().max(100).nullable().optional(),
      pinned: z.boolean().optional(),
      labels: z.array(z.string().min(1).max(40)).max(20).optional(),
      priority: z.enum(["hoog", "middel", "laag", "geen"]).optional(),
      reminder: dateArg.nullable().optional(),
      repeat: z.string().max(120).nullable().optional().describe("Herhaling als regel: FREQ=DAILY|WEEKLY|MONTHLY|YEARLY, met INTERVAL=n, BYDAY=MO,TU,WE,TH,FR,SA,SU (wekelijks) en ;FROM=DONE om vanaf het afvinken te rekenen. null = niet meer herhalen."),
    }),
    write: true,
    run: async (user, i) => (await import("@/lib/notes")).updateNote(user, i),
  }),
  tool({
    name: "set_reminder",
    description: "Zet je eigen herinnering op een taak, notitie of item (ook een item of subitem van een bord). at = YYYY-MM-DDTHH:MM, of alleen een dag (dan om 09:00); null haalt hem weg. Alleen jij krijgt de melding (en een mail als herinneringen per mail aan staan); collega's zien hem niet. Eén herinnering per taak; een nieuwe vervangt de oude. Schuift een herhalende taak door, dan schuift de herinnering mee.",
    input: z.object({ pageId: uuid, at: dateArg.nullable() }),
    write: true,
    run: async (user, i) => (await import("@/lib/reminders")).setReminder(user, i.pageId, i.at),
  }),
  tool({
    name: "list_reminders",
    description: "Al je eigen herinneringen: per taak of item het tijdstip, met titel.",
    input: z.object({}),
    write: false,
    run: async (user) => {
      const { remindersFor } = await import("@/lib/reminders");
      const mine = await remindersFor(user.id);
      const out: { pageId: string; title: string; at: string }[] = [];
      for (const [pageId, at] of Object.entries(mine).sort((a, b) => a[1].localeCompare(b[1]))) {
        const a = await access.getPageAccess(user, pageId).catch(() => null);
        if (a && !a.page.deletedAt) out.push({ pageId, title: a.page.title || "Naamloos", at });
      }
      return { reminders: out };
    },
  }),
  tool({
    name: "manage_note_lists",
    description: "Lijsten en mappen op het scherm Notities & taken beheren. create_list (name, type note|task, color, folder, view list|board|calendar, waarbij board de weergave Kolommen is), update_list (name, en newName/type/color/folder/view; folder null = uit de map), delete_list (de items komen in Postvak In, of met moveTo = naam van een andere lijst in die lijst; bij een takenlijst is dat beter, want een to-do zonder lijst en zonder datum wordt een notitie), create_folder, rename_folder (name, newName), delete_folder (de lijsten blijven, zonder map), move_list (name, en before of after = naam van een andere lijst; de lijst komt dan ook in de map van die lijst; of alleen folder = onderaan in die map), move_folder (name, before of after = naam van een andere map), create_label (name, color), update_label (name, en newName/color), delete_label (het label gaat ook van de items af). Kleuren: gray, brown, orange, yellow, green, blue, purple, pink, red.",
    input: z.object({
      action: z.enum(["create_list", "update_list", "delete_list", "create_folder", "rename_folder", "delete_folder", "move_list", "move_folder", "create_label", "update_label", "delete_label"]),
      name: z.string().min(1).max(100),
      before: z.string().min(1).max(100).optional(),
      after: z.string().min(1).max(100).optional(),
      newName: z.string().min(1).max(100).optional(),
      type: z.enum(["note", "task"]).optional(),
      color: z.enum(COLORS).optional(),
      folder: z.string().max(60).nullable().optional(),
      view: z.enum(["list", "board", "calendar"]).optional(),
      moveTo: z.string().min(1).max(100).optional(),
      databaseId: uuid.optional(),
    }),
    write: true,
    run: async (user, i) => (await import("@/lib/notes")).manageNoteLists(user, i),
  }),

  // --- Paginageschiedenis ----------------------------------------------------------------------
  tool({
    name: "list_page_versions",
    description: "Eerdere versies van de inhoud van een pagina (nieuwste eerst), met wie hem als laatste wijzigde en wanneer. Homebase bewaart de stand vlak voor een wijziging, hoogstens eens per tien minuten, 90 dagen lang.",
    input: z.object({ pageId: uuid, limit: z.number().int().min(1).max(200).optional() }),
    write: false,
    run: async (user, { pageId, limit }) => (await import("@/lib/versions")).listVersions(user, pageId, limit ?? 50),
  }),
  tool({
    name: "get_page_version",
    description: "De inhoud van een eerdere versie als Markdown.",
    input: z.object({ versionId: uuid }),
    write: false,
    run: async (user, { versionId }) => {
      const { html: _html, ...rest } = await (await import("@/lib/versions")).versionContent(user, versionId);
      return rest;
    },
  }),
  tool({
    name: "restore_page_version",
    description: "Zet een pagina terug naar een eerdere versie (inhoud en titel). De huidige stand blijft als versie bewaard. Vraagt bewerkrecht.",
    input: z.object({ versionId: uuid }),
    write: true,
    run: async (user, { versionId }) => (await import("@/lib/versions")).restoreVersion(user, versionId),
  }),

  // --- Reacties en updates --------------------------------------------------------------------
  tool({
    name: "list_decisions",
    description: "Besluiten, redenen en voorgeschiedenis bij een pagina of item. Een actueel besluit heeft geen replacedBy.",
    input: z.object({ pageId: uuid }),
    write: false,
    run: async (user, { pageId }) => (await import("@/lib/decisions")).listDecisions(user, pageId),
  }),
  tool({
    name: "record_decision",
    description: "Leg de huidige tekst van een update blijvend vast met een reden. Ook als de update wijzigt of verdwijnt, blijft het besluit op de pagina staan. Vervang eventueel een actueel besluit op dezelfde pagina via replacesId. Vereist bewerkrecht.",
    input: z.object({ commentId: uuid, reason: z.string().trim().min(1).max(2000), replacesId: uuid.optional() }),
    write: true,
    run: async (user, input) => (await import("@/lib/decisions")).recordDecision(user, input),
  }),
  tool({
    name: "list_comments",
    description: "De updates op een pagina of op een item van een bord: gesprekken met hun antwoorden, oudste eerst. Vastgezette gesprekken staan bovenaan (pinnedAt). Opgeloste gesprekken hebben resolvedAt. Per update likedBy (duim omhoog), seenBy (wie hem zag), teams (genoemde teams) en attachments (bijlagen: \"bestand-id/naam\", te openen via /api/files/bestand-id, of een https-link). body is Markdown (zie add_comment).",
    input: z.object({ pageId: uuid }),
    write: false,
    run: async (user, { pageId }) => {
      const { listComments } = await import("@/lib/comments");
      const { threads, canComment } = await listComments(user, pageId);
      return { canComment, threads };
    },
  }),
  tool({
    name: "preview_note_update",
    description: "Bekijk de tekst en bestanden van een eigen notitie voordat je een kopie deelt met add_comment. De bron blijft privé.",
    input: z.object({ noteId: uuid }),
    write: false,
    run: async (user, { noteId }) => (await import("@/lib/comments")).previewNoteUpdate(user, noteId),
  }),
  tool({
    name: "add_comment",
    description: "Schrijf een update op een pagina of een item. Met parentId antwoord je in een bestaand gesprek (en open je het weer als het opgelost was). Wie je in mention zet, krijgt een melding; zet @Naam dan ook in de tekst. Opmaak in body: **vet**, *cursief*, ~~doorgehaald~~, `code`, [tekst](https://…), en regels met '- ' of '1. ' worden een lijst. Bijlagen: https-links (bv. Box of SharePoint) of bestanden die al bij deze pagina horen (\"bestand-id/naam\", zoals in een bestandsveld); uploaden kan alleen in de app. body mag leeg zijn als er een bijlage is. Vraagt minstens 'Kan reageren'.",
    input: z.object({
      pageId: uuid,
      body: z.string().max(5000).default(""),
      copyFromNote: z.object({ noteId: uuid, fileIds: z.array(uuid).min(1).max(10) }).optional().describe("Geselecteerde bijlagen uit preview_note_update kopiëren voor alle lezers. Zet zelf de gekozen tekst in body."),
      attachments: z.array(z.string().min(1).max(2000)).max(10).optional().describe("Bijlagen: https-links of 'bestand-id/naam' van een bestand op deze pagina"),
      parentId: uuid.optional().describe("Antwoord op dit gesprek (id van een reactie erin)"),
      quote: z.string().max(500).optional().describe("Reageer op dit stuk tekst van de pagina (alleen bij een nieuw gesprek)"),
      mention: z.array(person).max(20).optional().describe("Collega's om te noemen"),
      mentionTeams: z.array(z.string().min(1).max(200)).max(10).optional().describe("Teams waar je in zit, om te noemen, op naam of id: alle leden die de pagina kunnen openen krijgen een melding. Zet @Teamnaam ook in de tekst."),
    }),
    write: true,
    run: async (user, i) => {
      const { addComment } = await import("@/lib/comments");
      const [mentions, mine] = await Promise.all([
        colleagueIds(i.mention ?? []),
        i.mentionTeams?.length ? access.myTeams(user) : [],
      ]);
      let teams: string[] = [];
      if (i.mentionTeams?.length) {
        teams = i.mentionTeams.map((x) => {
          const hit = mine.find((t) => t.id === x || t.name.toLowerCase() === x.trim().toLowerCase());
          if (!hit) throw new AccessError(`Team "${x}" niet gevonden, of je zit er niet in.`);
          return hit.id;
        });
      }
      return addComment(user, i.pageId, { body: i.body, copyFromNote: i.copyFromNote, attachments: i.attachments, parentId: i.parentId ?? null, mentions, teams, quote: i.quote ?? null });
    },
  }),
  tool({
    name: "like_comment",
    description: "Geef een update een duim omhoog, of haal hem weer weg (wisselt). Geeft liked terug. Vraagt minstens 'Kan reageren'.",
    input: z.object({ commentId: uuid }),
    write: true,
    run: async (user, { commentId }) => (await import("@/lib/comments")).toggleLike(user, commentId),
  }),
  tool({
    name: "pin_comment",
    description: "Zet een gesprek (update) bovenaan vast, of maak het los met pinned=false. Vraagt bewerkrecht.",
    input: z.object({ commentId: uuid, pinned: z.boolean().default(true) }),
    write: true,
    run: async (user, { commentId, pinned }) => {
      await (await import("@/lib/comments")).setPinned(user, commentId, pinned);
      return { ok: true };
    },
  }),
  tool({
    name: "edit_comment",
    description: "Pas de tekst van je eigen update aan (Markdown, zoals bij add_comment). Met attachments vervang je de bijlagen (een lege lijst haalt ze weg); zonder blijven ze staan.",
    input: z.object({ commentId: uuid, body: z.string().max(5000), mention: z.array(person).max(20).optional(), attachments: z.array(z.string().min(1).max(2000)).max(10).optional() }),
    write: true,
    run: async (user, i) => {
      const { editComment } = await import("@/lib/comments");
      await editComment(user, i.commentId, { body: i.body, attachments: i.attachments, mentions: await colleagueIds(i.mention ?? []) });
      return { ok: true };
    },
  }),
  tool({
    name: "delete_comment",
    description: "Verwijder een update (je eigen, of elke update als je volledige toegang hebt). De eerste update van een gesprek neemt de antwoorden mee.",
    input: z.object({ commentId: uuid }),
    write: true,
    run: async (user, { commentId }) => {
      const { deleteComment } = await import("@/lib/comments");
      return { ok: true, undo: (await deleteComment(user, commentId)).bon };
    },
  }),
  tool({
    name: "undo_delete",
    description: "Zet terug wat je net verwijderde met delete_comment, delete_board_automation, delete_row_template of delete_focus_record. Geef de waarde undo uit dat antwoord; die werkt een dag, alleen voor jou.",
    input: z.object({ undo: z.string().min(1).max(14_000_000) }),
    write: true,
    run: async (user, { undo }) => ({ ok: true, restored: (await (await import("@/lib/herstel")).zetTerug(user, undo)).soort }),
  }),
  tool({
    name: "resolve_comment",
    description: "Zet het gesprek van deze update op opgelost, of (resolved: false) weer open.",
    input: z.object({ commentId: uuid, resolved: z.boolean().optional().describe("Standaard true") }),
    write: true,
    run: async (user, { commentId, resolved }) => {
      const { setResolved } = await import("@/lib/comments");
      await setResolved(user, commentId, resolved ?? true);
      return { ok: true };
    },
  }),

  // --- Meldingen ------------------------------------------------------------------------------
  tool({
    name: "list_notifications",
    description:
      "Je inbox (nieuwste eerst): wie je noemde met @, een update bij jouw werk schreef, iets met je deelde, je aan een ruimte toevoegde of je in een persoonskolom zette. tab: all (standaard), mentions (Ik ben genoemd), assigned (Toegewezen) of saved (Bewaard); unreadOnly voor alleen ongelezen; before (tijdstip) om verder terug te bladeren. Per melding saved, itemOf (het bord als het om een item gaat) en canReply: dan kun je antwoorden met add_comment, met parentId = details.commentId. Met het aantal ongelezen per tabblad. " +
      "grouped: true (Homebase Labs, Inbox naar nul) geeft één regel per item, zoals het scherm: view todo (Te doen, ongelezen; standaard), later (op later gezet, met wanneer het terugkomt) of done (Afgehandeld, met search op de titel), of een tab als filter; per regel pageId, title, board, deadline (van een open item), question (een collega vroeg je iets en wacht op antwoord), summary (\"3 updates, 1 vermelding\"), actors, unread, latestAt, later ({ tot, ofEerder }), returned (terug van later: om tijd of activiteit, met wie) en de nieuwste meldingen. Bladeren met offset (aantal regels dat je al hebt). Afhandelen of later per item: update_notification met pageId.",
    input: z.object({
      limit: z.number().int().min(1).max(100).optional(),
      tab: z.enum(["all", "mentions", "assigned", "saved"]).optional(),
      unreadOnly: z.boolean().optional(),
      before: z.iso.datetime().optional(),
      grouped: z.boolean().optional().describe("Homebase Labs (Inbox naar nul): één regel per item, zoals het scherm."),
      view: z.enum(["todo", "later", "done"]).optional().describe("Alleen met grouped: Te doen (standaard), Later of Afgehandeld."),
      search: z.string().max(200).optional().describe("Alleen met grouped: zoek op de titel van het item of de pagina."),
      offset: z.number().int().min(0).max(10_000).optional().describe("Alleen met grouped: hoeveel regels je al hebt."),
    }),
    write: false,
    run: async (user, { limit, tab, unreadOnly, before, grouped, view, search, offset }) => {
      if (!grouped) {
        if (view || search !== undefined || offset !== undefined) throw new AccessError("view, search en offset werken alleen met grouped: true.");
        const { listNotifications, unreadPerTab } = await import("@/lib/notifications");
        const [items, counts] = await Promise.all([listNotifications(user, limit ?? 30, { tab, unreadOnly, before }), unreadPerTab(user)]);
        return { unread: counts.all, counts, items };
      }
      await (await import("@/lib/labs")).vereisLab(user, "inbox-naar-nul");
      const { haalInbox } = await import("@/lib/inbox-nul");
      const { samenvatting } = await import("@/lib/inbox-nul-model");
      const weergave = view ?? (tab && tab !== "all" ? tab : "todo");
      const p = await haalInbox(user, { weergave, vanaf: offset, zoek: search, aantal: limit });
      return {
        view: weergave,
        counts: p.tellers,
        more: p.meer,
        groups: p.regels.map((r) => ({
          pageId: r.pageId,
          key: r.key,
          title: r.titel,
          itemOf: r.itemOf,
          board: r.bord,
          deadline: r.deadline,
          question: r.vraag,
          summary: samenvatting(r.soorten),
          kinds: r.soorten,
          actors: r.wie.map((w) => w.naam),
          unread: r.ongelezen,
          latestAt: r.laatste,
          saved: r.bewaard,
          later: r.later ? { tot: r.later.tot, ofEerder: r.later.ofEerder } : null,
          returned: r.terug,
          replyTo: r.antwoordOp,
          notificationIds: r.ids,
          notifications: r.meldingen.slice(0, 10).map(({ actorId: _a, vraag: _v, ...n }) => n),
        })),
      };
    },
  }),
  tool({
    name: "update_notification",
    description:
      "Een melding in je inbox aanpassen: read (gelezen of weer ongelezen) en/of saved (bewaren onder Bewaard, of daar weghalen). " +
      "Homebase Labs (Inbox naar nul): met pageId in plaats van id geldt het voor alle meldingen van dat item (read: true = afhandelen, read: false = terug naar Te doen); later: { tot, ofEerder } zet wat nog open staat op later, of de nieuwste melding als alles al afgehandeld is (tot = tijdstip, hooguit 90 dagen vooruit; ofEerder standaard true: terug zodra er iets nieuws over het item komt), later: null haalt ze nu terug. Op later gaat er intussen geen mail over.",
    input: z.object({
      id: uuid.optional(),
      pageId: uuid.optional().describe("Homebase Labs: alle meldingen van dit item."),
      read: z.boolean().optional(),
      saved: z.boolean().optional(),
      later: z.object({ tot: z.iso.datetime({ offset: true }), ofEerder: z.boolean().optional() }).nullable().optional().describe("Homebase Labs: op later zetten, of (null) nu terughalen."),
    }),
    write: true,
    run: async (user, { id, pageId, read, saved, later }) => {
      if (!id && !pageId) throw new AccessError("Geef id (één melding) of pageId (alle meldingen van een item).");
      if (pageId || later !== undefined) {
        await (await import("@/lib/labs")).vereisAfhandelen(user);
        if (saved !== undefined && !id) throw new AccessError("Bewaren gaat per melding: geef id.");
        const lib = await import("@/lib/inbox-nul");
        const doel = pageId ? { pageId } : { ids: [id!] };
        let changed = 0;
        if (saved !== undefined) await (await import("@/lib/notifications")).setSaved(user, id!, saved);
        if (later) changed += (await lib.zetOpLater(user, doel, { tot: later.tot, ofEerder: later.ofEerder ?? true })).length;
        else if (later === null) changed += (await lib.haalTerug(user, doel)).length;
        if (read === true) changed += (await lib.handelAf(user, doel)).length;
        if (read === false) changed += (await lib.terugNaarTeDoen(user, doel)).length;
        return { ok: true, changed };
      }
      const { markRead, markUnread, setSaved } = await import("@/lib/notifications");
      if (saved !== undefined) await setSaved(user, id!, saved);
      if (read === true) await markRead(user, [id!]);
      if (read === false) await markUnread(user, [id!]);
      return { ok: true };
    },
  }),
  tool({
    name: "mark_notifications_read",
    description:
      "Markeer meldingen als gelezen: de opgegeven id's, of zonder ids alles. Homebase Labs (Inbox naar nul): pageId handelt alle meldingen van dat item af; later: { tot, ofEerder } zet de opgegeven meldingen (ids of pageId) die nog open staan op later in plaats van gelezen; is alles al afgehandeld, dan de nieuwste (hooguit 90 dagen vooruit).",
    input: z.object({
      ids: z.array(uuid).max(100).optional(),
      pageId: uuid.optional().describe("Homebase Labs: alle meldingen van dit item."),
      later: z.object({ tot: z.iso.datetime({ offset: true }), ofEerder: z.boolean().optional() }).optional().describe("Homebase Labs: op later in plaats van gelezen."),
    }),
    write: true,
    run: async (user, { ids, pageId, later }) => {
      if (pageId || later) {
        await (await import("@/lib/labs")).vereisAfhandelen(user);
        const lib = await import("@/lib/inbox-nul");
        if (!pageId && !ids?.length) throw new AccessError("Later gaat over een item (pageId) of bepaalde meldingen (ids).");
        const doel = pageId ? { pageId } : { ids };
        const changed = later ? (await lib.zetOpLater(user, doel, { tot: later.tot, ofEerder: later.ofEerder ?? true })).length : (await lib.handelAf(user, doel)).length;
        return { ok: true, changed };
      }
      const { markRead } = await import("@/lib/notifications");
      await markRead(user, ids);
      return { ok: true };
    },
  }),
  tool({
    name: "list_boards",
    description: "Alle borden waar je bij kunt, per ruimte (zoals het scherm Borden): per bord id, title, parentTitle (de pagina waar het op staat), updatedAt, favorite, ownerId en ownerName (de eigenaar), archivedAt en de getallen items, open, late (te laat) en mine (aan jou toegewezen). canCreate zegt of je in die ruimte een nieuw bord mag maken (create_database met template bord). Optioneel query om op titel te zoeken. Gearchiveerde borden alleen met archived: true (dan alleen die). Dashboards staan er ook in, met kind \"dashboard\" (borden hebben kind \"board\") en connected: de borden die het dashboard verbindt; hun getallen zijn opgeteld over die borden.",
    input: z.object({ query: z.string().max(200).optional(), archived: z.boolean().optional() }),
    write: false,
    run: async (user, { query, archived }) => {
      const spaces = await (await import("@/lib/board-list")).listBoards(user);
      const q = query?.trim().toLocaleLowerCase("nl");
      return spaces
        .map((s) => ({ ...s, boards: s.boards.filter((b) => !!b.archivedAt === !!archived && (!q || b.title.toLocaleLowerCase("nl").includes(q))) }))
        .filter((s) => !(q || archived) || s.boards.length);
    },
  }),
  tool({
    name: "create_dashboard",
    description: "Maak een dashboard bij Borden: een pagina die 1 tot 10 borden verbindt (zoals een dashboard in Monday). Hij begint met een kalender van alle deadlines van die borden (items en subitems), staat op volle breedte en heeft bovenaan de filters die voor de hele pagina gelden. Voeg meer toe met write_page_content (blokken calendar, work, chart of een bord); de lijst met verbonden borden houdt Homebase zelf bij. Geef spaceId (een ruimte waar je mag maken) of parentId (een pagina waaronder hij komt).",
    input: z.object({ spaceId: uuid.optional(), parentId: uuid.optional(), title: z.string().trim().max(200), boardIds: z.array(uuid).min(1).max(10) }),
    write: true,
    run: async (user, i) => {
      if (!i.spaceId && !i.parentId) throw new AccessError("Geef spaceId of parentId.");
      return (await import("@/lib/dashboards")).createDashboard(user, i);
    },
  }),
  tool({
    name: "set_dashboard",
    description: "Zet een bestaande pagina als dashboard bij Borden (dashboard: true) of haal hem daar weg (false). Alleen voor een gewone pagina die je mag bewerken; de inhoud verandert niet. De verbonden borden zijn de borden in de blokken op de pagina (kalender, werkblok, grafiek, bord).",
    input: z.object({ pageId: uuid, dashboard: z.boolean() }),
    write: true,
    run: async (user, { pageId, dashboard }) => (await import("@/lib/dashboards")).setDashboard(user, pageId, dashboard),
  }),
  tool({
    name: "get_board_owner",
    description: "Eigenaar en archiefstatus van een bord (R40): ownerId, ownerName, archivedAt, lastActivity (laatste wijziging aan bord of items), stale (90 dagen niets gebeurd), canManage (mag jij eigenaar wijzigen en archiveren) en candidates (wie eigenaar kan worden: wie het bord mag bewerken).",
    input: z.object({ boardId: uuid }),
    write: false,
    run: async (user, { boardId }) => {
      const lib = await import("@/lib/board-owner");
      const info = await lib.boardOwnerInfo(user, boardId);
      return { ...info, candidates: info.canManage ? await lib.ownerCandidates(user, boardId) : [] };
    },
  }),
  tool({
    name: "set_board_owner",
    description: "Maak een collega eigenaar van een bord (R40). Mag de eigenaar zelf en wie volledige toegang heeft. De nieuwe eigenaar moet het bord mogen bewerken en krijgt een melding.",
    input: z.object({ boardId: uuid, ownerId: uuid }),
    write: true,
    run: async (user, { boardId, ownerId }) => (await import("@/lib/board-owner")).setBoardOwner(user, boardId, ownerId),
  }),
  tool({
    name: "archive_board",
    description: "Archiveer een bord (archived: true) of zet het terug (false) (R40). Een gearchiveerd bord staat onder Gearchiveerd op Borden, telt niet mee in Mijn werk en zijn tijdautomatiseringen staan stil; je kunt het gewoon openen. keep: true betekent \"nog in gebruik\": de vraag Archiveren? verdwijnt tot het bord weer 90 dagen stil ligt. Mag de eigenaar en wie volledige toegang heeft.",
    input: z.object({ boardId: uuid, archived: z.boolean().optional(), keep: z.boolean().optional() }),
    write: true,
    run: async (user, { boardId, archived, keep }) => {
      const lib = await import("@/lib/board-owner");
      if (keep) await lib.keepBoard(user, boardId);
      else if (archived !== undefined) await lib.setBoardArchived(user, boardId, archived);
      else throw new (await import("@/lib/access")).AccessError("Geef archived of keep.");
      return lib.boardOwnerInfo(user, boardId);
    },
  }),
  tool({
    name: "get_board_checklist",
    description:
      "De overstapchecklist van een bord (fase 7): wat je na een import uit Monday opnieuw opzet. Geeft null als het bord er geen heeft. Per punt: id (eigenaar, delen, personen, kolommen, bijlagen, deadline, weergaven, automatiseringen, collegas, monday), done, auto (vanzelf afgevinkt: het bord is gedeeld, heeft meer dan één weergave, een deadlinekolom of een automatisering) en details (bijvoorbeeld namen die de import niet vond). Plus doneCount, total, closed en canManage.",
    input: z.object({ boardId: uuid }),
    write: false,
    run: async (user, { boardId }) => (await import("@/lib/board-checklist")).getBoardChecklist(user, boardId),
  }),
  tool({
    name: "update_board_checklist",
    description:
      "Werk de overstapchecklist van een bord bij. action: start (een checklist beginnen, of een gesloten checklist weer openen), check of uncheck (één punt, met item), close (klaar of niet meer nodig; blijft bewaard) of reopen. Mag de eigenaar en wie volledige toegang heeft. Geeft de checklist terug.",
    input: z.object({ boardId: uuid, action: z.enum(["start", "check", "uncheck", "close", "reopen"]), item: z.enum(CHECKLIST_ITEM_IDS).optional() }),
    write: true,
    run: async (user, { boardId, action, item }) => {
      const lib = await import("@/lib/board-checklist");
      if (action === "start") return lib.startBoardChecklist(user, boardId);
      if (action === "close" || action === "reopen") return lib.closeBoardChecklist(user, boardId, action === "close");
      if (!item) throw new AccessError("Geef bij check en uncheck het punt (item).");
      return lib.setChecklistItem(user, boardId, item, action === "check");
    },
  }),
  tool({
    name: "get_activity",
    description: "Het activiteitenlog: wie wat wanneer aanpaste, nieuwste eerst. Geef rowId (één item) of databaseId (een heel bord). Per regel: kind (created, updated, deleted, restored), field, from, to, via (automatisering of terugzetten), at, sentence (de zin zoals in de app), canRevert (deze ene wijziging terug te zetten), batchId en canRevertBatch. Regels met dezelfde batchId horen bij één bulkactie (meerdere items tegelijk aanpassen, archiveren of verwijderen, plakken, een item met subitems, update_rows, add_rows); leeg = een losse wijziging. Zo'n bulkactie draai je in één keer terug met revert_activity en batchId. before = een tijdstip om verder terug te bladeren. Kolommen en groepen die je niet mag zien, staan er niet in.",
    input: z.object({ rowId: uuid.optional(), databaseId: uuid.optional(), limit: z.number().int().min(1).max(200).optional(), before: z.iso.datetime().optional() }),
    write: false,
    run: async (user, i) => (await import("@/lib/activity")).listActivity(user, { rowId: i.rowId, databaseId: i.databaseId }, { limit: i.limit, before: i.before }),
  }),
  tool({
    name: "get_board_chart",
    description:
      "Reken een grafiek uit over een of meer borden (maximaal 10), zoals het grafiekblok op een dashboardpagina. kind: bar of donut (per groep), number (één getal) of trend (verloop per week uit het activiteitenlog). groupBy: een kolom-id van het eerste bord (de andere borden volgen op dezelfde id of dezelfde naam), @board (per bord) of @statusGroup (Te doen, Bezig, Klaar; standaard). metric: count, sum:kolom-id of avg:kolom-id. onlyOpen: alleen wat niet klaar is. Bij trend: measure open (open items aan het eind van elke week), created (nieuwe items per week) of done (items die die week klaar kwamen), en weeks (8, 12 of 26). Geeft points (label, value, en perBoard bij meer borden) en total, of bij trend per week (maandag) een value. skipped = borden zonder het gekozen kolom. Telt alleen items (geen subitems), tenzij de kolom over subitems gaat. Met jouw rechten.",
    input: z.object({
      boardIds: z.array(uuid).min(1).max(10),
      kind: z.enum(["bar", "donut", "number", "trend"]),
      groupBy: z.string().max(80).optional(),
      metric: z.string().max(80).optional(),
      onlyOpen: z.boolean().optional(),
      measure: z.enum(["open", "created", "done"]).optional(),
      weeks: z.union([z.literal(8), z.literal(12), z.literal(26)]).optional(),
    }),
    write: false,
    run: async (user, i) => (await import("@/lib/charts")).boardChart(user, i),
  }),
  tool({
    name: "my_recent_updates",
    description: "De nieuwste updates van anderen op items waar jij in een personenkolom staat of die je volgt (zoals op Overzicht), nieuwste eerst. Per update: rowId, rowTitle, boardTitle, authorName (of automation), excerpt, at en reply (een antwoord in een gesprek). limit standaard 6, hoogstens 30.",
    input: z.object({ limit: z.number().int().min(1).max(30).optional() }),
    write: false,
    run: async (user, { limit }) => (await import("@/lib/work")).myRecentUpdates(user, limit),
  }),
  tool({
    name: "get_board_work",
    description:
      "De werkblokken van een dashboardpagina, over een of meer borden (maximaal 10), met jouw rechten. kind: person (het open werk van people, per periode zoals Mijn werk: te laat, vandaag, morgen, deze week, volgende week, later, zonder datum; subitems gaan voor hun hoofditem), workload (per persoon: open, te laat en de komende 7 dagen; met people alleen die personen), battery (per bord hoeveel items te doen, bezig, klaar of gesloten zijn, en het percentage klaar), deadlines (open werk met een deadline deze week; overdue: true zet wat te laat is erbij, standaard aan) of updates (de nieuwste updates op items, limit standaard 10). people: gebruikers-id's of @me (standaard @me). De deadline is de deadlinekolom van het bord.",
    input: z.object({
      kind: z.enum(["person", "workload", "battery", "deadlines", "updates"]),
      boardIds: z.array(uuid).min(1).max(10),
      people: z.array(z.union([uuid, z.literal("@me")])).max(50).optional(),
      overdue: z.boolean().optional(),
      limit: z.number().int().min(1).max(50).optional(),
    }),
    write: false,
    run: async (user, i) => (await import("@/lib/work")).boardWork(user, i),
  }),
  tool({
    name: "revert_activity",
    description:
      "Zet wijzigingen uit het activiteitenlog terug. Geef precies één van: id (één wijziging uit get_activity, alleen als canRevert: de kolom krijgt weer de waarde van daarvoor; antwoord { rowId, reverted, sentence, revertBatchId }, en bij reverted false reason: gewijzigd (met changedBy en changedAt) of alTerug), ids (een paar losse wijzigingen samen, tot 200) of batchId (een hele bulkactie in één keer, de batchId uit get_activity, update_rows of add_rows; alleen als canRevertBatch). Altijd geldt per item en kolom dezelfde rechtencontrole als bij zelf aanpassen, en de conflictregel: een veld gaat alleen terug als het nog is wat die wijziging achterliet; wat een collega daarna wijzigde, blijft staan. Verwijderde items komen terug uit de prullenbak (zoals restore_row), items die de bulkactie maakte gaan weer naar de prullenbak, gearchiveerde items staan weer op het bord. Antwoord bij ids en batchId: restored en skipped (aantallen), reverted en notReverted (per regel rowId, rowTitle, field, kind, sentence en bij notReverted reason: gewijzigd (met changedBy en changedAt), geenRecht, weg, kanNiet of alTerug) en revertBatchId (het terugdraaien zelf, ook weer in één keer terug te draaien).",
    input: z.object({ id: uuid.optional(), ids: z.array(uuid).min(1).max(200).optional(), batchId: uuid.optional() }),
    write: true,
    run: async (user, i) => {
      const lib = await import("@/lib/activity");
      if ([i.id, i.ids, i.batchId].filter(Boolean).length > 1) throw new AccessError("Geef id, ids of batchId, niet allebei.");
      if (i.batchId) return lib.revertActivityBatch(user, i.batchId);
      if (i.ids) return lib.revertActivities(user, i.ids);
      if (!i.id) throw new AccessError("Geef id (één wijziging), ids (een paar losse) of batchId (een hele bulkactie).");
      return lib.revertActivity(user, i.id);
    },
  }),
  tool({
    name: "list_deleted_rows",
    description: "Verwijderde items van een bord, om terug te zetten met restore_row.",
    input: z.object({ databaseId: uuid }),
    write: false,
    run: async (user, { databaseId }) => dbs.deletedRows(user, databaseId),
  }),
  tool({
    name: "restore_row",
    description: "Zet een verwijderde item terug in zijn bord.",
    input: z.object({ rowId: uuid }),
    write: true,
    run: async (user, { rowId }) => (await dbs.restoreRow(user, rowId), { ok: true }),
  }),

  // --- Gedeelde ruimtes ------------------------------------------------------------------------
  tool({
    name: "create_shared_space",
    description: "Maak een team (alleen beheerders); jij krijgt volledige toegang en kunt collega's toevoegen. Geen beheerder en nog geen team? Vraag erom met request_team.",
    input: z.object({ name: z.string().min(1).max(80) }),
    write: true,
    run: async (user, { name }) => {
      const s = await spacesLib.createSharedSpace(user, name);
      return { id: s.id, name: s.name };
    },
  }),
  // --- Bij welk team hoor je? (batch 6) -------------------------------------------------------------
  tool({
    name: "get_team_requests",
    description:
      "Verzoeken om bij een team te horen. own: heb je zelf nog geen team, dan staan hier de teams waaruit je kunt kiezen (teams) en je eigen laatste verzoek (request, met status open, goedgekeurd, afgewezen of ingetrokken). toAnswer: openstaande verzoeken van collega's waar jij over beslist, als teamlead van dat team of als beheerder.",
    input: z.object({}),
    write: false,
    run: async (user) => {
      const lib = await import("@/lib/team-verzoek");
      const [k, open] = await Promise.all([lib.teamKeuze(user), lib.openVerzoeken(user)]);
      return {
        own: { withoutTeam: k.zonderTeam, teams: k.teams.map((s) => ({ id: s.id, name: s.name })), request: k.verzoek },
        toAnswer: open.map((v) => ({ requestId: v.id, name: v.name, teamId: v.teamId, team: v.team, requestedAt: v.gevraagdOp })),
      };
    },
  }),
  tool({
    name: "request_team",
    description: "Vraag voor jezelf om bij een team te horen (alleen als je nog in geen enkel team zit). De teamleads en beheerders krijgen een melding. Een openstaand verzoek aan een ander team vervalt. team = id of naam uit get_team_requests.",
    input: z.object({ team: z.string().min(1).max(200) }),
    write: true,
    run: async (user, { team }) => {
      const lib = await import("@/lib/team-verzoek");
      const { teams, zonderTeam } = await lib.teamKeuze(user);
      const naam = team.trim().toLowerCase();
      const s = teams.find((x) => x.id === team) ?? teams.find((x) => x.name.trim().toLowerCase() === naam);
      if (!s) throw new AccessError(zonderTeam ? `Er is geen team ‘${team}’. Kies uit get_team_requests.` : t("teamVerzoek.alInTeam"));
      return lib.vraagTeam(user, s.id);
    },
  }),
  tool({
    name: "cancel_team_request",
    description: "Trek je eigen openstaande verzoek om bij een team te horen in. Was het al behandeld, dan verandert er niets en staat in status hoe het afliep.",
    input: z.object({}),
    write: true,
    run: async (user) => (await import("@/lib/team-verzoek")).trekVerzoekIn(user),
  }),
  tool({
    name: "answer_team_request",
    description:
      "Keur een verzoek om bij een team te horen goed of wijs het af (alleen de teamlead van dat team of een beheerder, nooit je eigen verzoek). Goedkeuren maakt de collega lid met bewerkrecht. Al behandeld of ingetrokken: er verandert niets en already is true. anyway: true keurt een eerder afgewezen verzoek alsnog goed.",
    input: z.object({ requestId: uuid, approve: z.boolean(), anyway: z.boolean().optional() }),
    write: true,
    run: async (user, i) => {
      const r = await (await import("@/lib/team-verzoek")).behandelVerzoek(user, i.requestId, i.approve, { toch: i.anyway });
      return { status: r.status, already: r.al, message: r.tekst };
    },
  }),
  tool({
    name: "get_starter_pack",
    description:
      "Het startpakket van een team: notitielijsten, welkomstpagina en to-do's met een dag, die een nieuwe collega één keer krijgt als hij bij het team komt. Voor beheerders en teamleads van dat team. saved: false = nog het voorstel bij de naam van het team. team = id of naam.",
    input: z.object({ team: z.string().min(1).max(200) }),
    write: false,
    run: async (user, { team }) => {
      const p = await (await import("@/lib/startpakket")).startpakketVan(user, await pakketTeam(user, team));
      return { teamId: p.teamId, team: p.team, saved: p.eigen, canEdit: p.magAanpassen, ...pakketUit(p.pakket) };
    },
  }),
  tool({
    name: "set_starter_pack",
    description:
      "Sla het startpakket van een team op (vervangt het hele pakket). Beheerders altijd; een teamlead van dit team zodra een beheerder de eerste versie maakte. Geldt voor wie daarna als nieuwe collega bij het team komt; bestaande collega's merken niets. day 1 = de dag waarop iemand bij het team komt, werkdagen tellen.",
    input: z.object({
      team: z.string().min(1).max(200),
      enabled: z.boolean().default(true),
      lists: z.array(z.object({ name: z.string().min(1).max(60), type: z.enum(["note", "task"]).default("note") })).max(20),
      welcomePage: z.object({ title: z.string().min(1).max(120), markdown: z.string().max(10_000) }).nullable().default(null),
      todos: z.array(z.object({ title: z.string().min(1).max(200), day: z.number().int().min(1).max(60) })).max(40),
    }),
    write: true,
    run: async (user, i) => {
      const p = await (await import("@/lib/startpakket")).zetStartpakket(user, await pakketTeam(user, i.team), {
        aan: i.enabled,
        lijsten: i.lists.map((l) => ({ naam: l.name, soort: l.type === "task" ? "todo" : "notities" })),
        welkom: i.welcomePage && { titel: i.welcomePage.title, tekst: i.welcomePage.markdown },
        stappen: i.todos.map((x) => ({ tekst: x.title, dag: x.day })),
      });
      return { teamId: p.teamId, team: p.team, saved: true, ...pakketUit(p.pakket) };
    },
  }),
  tool({
    name: "get_shared_space",
    description: "Een team met zijn leden, hun niveau en hun rol (member of lead = teamlead), en in space de teamstandaard voor deadlinemails (deadlineMail aan/uit, deadlineMailDays dagen vooraf).",
    input: z.object({ spaceId: uuid }),
    write: false,
    run: async (user, { spaceId }) => spacesLib.getSharedSpace(user, spaceId),
  }),
  tool({
    name: "get_team_overview",
    description:
      "Teamoverzicht van een team waar je lid van bent (zoals bovenaan de teampagina): alleen borden in het team en borden die met het team gedeeld zijn, met jouw rechten. Per bord open, te laat en procent klaar; open werk per teamlid (open, te laat, deze week); wat te laat is en de deadlines van deze week (elk hoogstens 15); de nieuwste updates. Wat niet met het team gedeeld is, telt nergens mee. team = id of naam.",
    input: z.object({ team: z.string().min(1).max(200) }),
    write: false,
    run: async (user, { team }) => (await import("@/lib/team-overview")).teamOverview(user, await teamId(user, team)),
  }),
  tool({
    name: "rename_shared_space",
    description: "Hernoem een team (volledige toegang nodig).",
    input: z.object({ spaceId: uuid, name: z.string().min(1).max(80) }),
    write: true,
    run: async (user, i) => (await spacesLib.renameSharedSpace(user, i.spaceId, i.name), { ok: true }),
  }),
  tool({
    name: "set_shared_space_icon",
    description: "Geef een team een emoji als icoon (null haalt hem weg). Voor leden met volledige toegang en beheerders.",
    input: z.object({ spaceId: uuid, icon: z.string().min(1).max(16).nullable() }),
    write: true,
    run: async (user, i) => (await spacesLib.setSharedSpaceIcon(user, i.spaceId, i.icon), { ok: true }),
  }),
  tool({
    name: "trash_shared_space",
    description: "Verplaats een team met al zijn pagina's naar de prullenbak (30 dagen terug te zetten). Voor leden met volledige toegang en beheerders.",
    input: z.object({ spaceId: uuid }),
    write: true,
    run: async (user, { spaceId }) => (await spacesLib.trashSharedSpace(user, spaceId), { ok: true }),
  }),
  tool({
    name: "restore_shared_space",
    description: "Zet een team uit de prullenbak terug, met de pagina's die samen met de ruimte zijn verwijderd.",
    input: z.object({ spaceId: uuid }),
    write: true,
    run: async (user, { spaceId }) => (await spacesLib.restoreSharedSpace(user, spaceId), { ok: true }),
  }),
  tool({
    name: "set_shared_space_member",
    description: "Voeg een collega toe aan een team, wijzig diens niveau, of haal hem eruit (level null).",
    input: z.object({ spaceId: uuid, person, level: level.nullable() }),
    write: true,
    run: async (user, i) => (await spacesLib.setSharedSpaceMember(user, i.spaceId, await colleagueId(i.person), i.level), { ok: true }),
  }),
  tool({
    name: "set_team_lead",
    description: "Maak een lid van een team teamlead (lead: true) of weer gewoon lid (false). Een teamlead krijgt volledige toegang en mag open werk van leden overdragen. Volledige toegang nodig.",
    input: z.object({ spaceId: uuid, person, lead: z.boolean() }),
    write: true,
    run: async (user, i) => (await spacesLib.setTeamLead(user, i.spaceId, await colleagueId(i.person), i.lead), { ok: true }),
  }),
  tool({
    name: "transfer_team_work",
    description: "Draag het open werk van een lid over aan een ander lid van dezelfde team, bijvoorbeeld bij een vertrek: in elk item en subitem in de ruimte komt de nieuwe persoon op de plek van de oude in de personenkolommen. Klaar, gesloten of gearchiveerd werk blijft staan. Voor teamleads en leden met volledige toegang. Geeft het aantal overgedragen (moved) en overgeslagen (skipped) items.",
    input: z.object({ spaceId: uuid, from: person, to: person }),
    write: true,
    run: async (user, i) => {
      const [from, to] = await colleagueIds([i.from, i.to]);
      return spacesLib.transferTeamWork(user, i.spaceId, from, to);
    },
  }),

  tool({
    name: "preview_work_handover",
    description: "Werk overdragen bij vertrek (R37), eerst bekijken: wat er van een collega overgaat binnen de teams die je beheert (beheerder: alle teams; met spaceId alleen die ruimte). Geeft openItems (open items en subitems), automations (die de collega maakte), boards (waarvan de collega eigenaar is), privateReminders (persoonlijke herinneringen op items: gaan niet mee, privé).",
    input: z.object({ person, spaceId: uuid.optional() }),
    write: false,
    // Wie al vertrokken is (account uit), staat niet meer bij de collega's: dan op id.
    run: async (user, i) => (await import("@/lib/offboarding")).offboardingPreview(user, isUuid(i.person) ? i.person : await colleagueId(i.person), { spaceId: i.spaceId }),
  }),
  tool({
    name: "transfer_work_on_leaving",
    description: "Werk overdragen bij vertrek (R37), in één keer: binnen de teams die je beheert (beheerder: alle; met spaceId alleen die ruimte) gaan open items en subitems (items), de automatiseringen (automations) en het eigenaarschap van borden (boards) naar de opvolger, alleen waar die het bord mag bewerken. Elk onderdeel staat standaard aan. Privé blijft privé: persoonlijke herinneringen gaan niet mee. De privé-ruimte gaat nooit mee. Alleen beheerders: deactivate (account uitzetten). Geeft per onderdeel wat er gebeurde, en lines als korte zinnen.",
    input: z.object({ from: person, to: person, spaceId: uuid.optional(), items: z.boolean().optional(), automations: z.boolean().optional(), boards: z.boolean().optional(), deactivate: z.boolean().optional() }),
    write: true,
    run: async (user, i) => {
      const lib = await import("@/lib/offboarding");
      const [from, to] = isUuid(i.from) ? [i.from, await colleagueId(i.to)] : await colleagueIds([i.from, i.to]);
      const result = await lib.transferAllWork(user, { fromUserId: from, toUserId: to, spaceId: i.spaceId, items: i.items, automations: i.automations, boards: i.boards, deactivate: i.deactivate });
      const toUser = await (await import("@/lib/access")).getUser(to);
      return { ...result, lines: lib.describeResult(result, toUser?.name ?? "de opvolger") };
    },
  }),
  tool({
    name: "set_team_deadline_mail",
    description: "Stel de standaard voor deadlinemails van een team in: on = krijgen eigenaren van items een mail (voor elk team voorlopig uit tot iemand het aanzet), days = hoeveel dagen vooraf de eerste mail gaat (0, 1, 2, 3, 5 of 7; op de dag zelf altijd). Leden kunnen zelf afwijken. Voor teamleads en leden met volledige toegang.",
    input: z.object({ spaceId: uuid, on: z.boolean().optional(), days: z.number().int().optional() }),
    write: true,
    run: async (user, i) => spacesLib.setTeamDeadlineMail(user, i.spaceId, { on: i.on, days: i.days }),
  }),
  tool({
    name: "set_board_mail_muted",
    description: "Geen deadlinemails meer over een bord (muted: true), of weer wel (false). Meldingen in Homebase blijven. Zonder databaseId: de lijst van borden waar je geen mails meer over krijgt.",
    input: z.object({ databaseId: uuid.optional(), muted: z.boolean().optional() }),
    write: true,
    run: async (user, i) => {
      const m = await import("@/lib/mail-mutes");
      if (i.databaseId) await m.setBoardMailMuted(user, i.databaseId, i.muted ?? true);
      return { muted: await m.listMutedBoards(user) };
    },
  }),

  tool({
    name: "block_api_access",
    description:
      "Maak een ruimte (spaceId) of een bord (databaseId) niet beschikbaar via de API en de MCP, ook niet met jouw sleutel (R32). Daarna kun je er via de API niets meer mee, en verdwijnt het uit zoekresultaten, overzichten en meldingen in de API. Weer beschikbaar maken kan alleen in Homebase zelf (bij het bord: Eigenaar → API en MCP; bij een ruimte: de pagina van de ruimte). Mag wie de ruimte of het bord beheert.",
    input: z.object({ spaceId: uuid.optional(), databaseId: uuid.optional() }).refine((i) => Boolean(i.spaceId) !== Boolean(i.databaseId), "Geef óf spaceId óf databaseId."),
    write: true,
    run: async (user, i) => {
      const m = await import("@/lib/api-access");
      if (i.spaceId) await m.setSpaceApiBlocked(user, i.spaceId, true);
      else await m.setBoardApiBlocked(user, i.databaseId!, true);
      return { ok: true, message: "Niet meer beschikbaar via de API en de MCP." };
    },
  }),

  // --- Feedback -------------------------------------------------------------------------------
  tool({
    name: "send_feedback",
    description:
      "Stuur feedback over Homebase: een bug, een functieverzoek of iets anders. Wordt een issue in de openbare GitHub-repo Dutchtoysgroup/homebase (met de naam van je account, niet je e-mailadres). Platte tekst, titel 3-120 tekens, omschrijving tot 5000 tekens, hooguit 5 per uur en 20 per dag. Geeft het issuenummer terug.",
    input: feedbackInput,
    write: true,
    run: async (user, i) => sendFeedback(user, i, { via: "api" }),
  }),

  // --- Beheer (alleen beheerders) ---------------------------------------------------------------
  tool({
    name: "admin_overview",
    description: "Beheer: alle gebruikers (naam, e-mail, beheerder, actief), de teams waar je zelf lid van bent, het beheerlog en Homebase Labs (per functie de fase, de testers, wie hem zelf uitzette en bij hoeveel collega's hij aan staat). Geen inzage in privé-pagina's of in ruimtes waar je niet voor bent uitgenodigd.",
    input: z.object({}),
    write: false,
    adminOnly: true,
    run: async (user) => ({ ...(await admin.adminOverview(user)), labs: await (await import("@/lib/labs")).labsOverzicht(user) }),
  }),
  tool({
    name: "admin_usage",
    description:
      "Beheer: wordt Homebase gebruikt (R4)? Per week (laatste 8 weken, maandag als datum, deze week loopt nog): active (collega's die Homebase gebruikten, via de app of API/MCP, elk één keer), activeApp, activeApi, boardsUpdated (borden met een nieuw of gewijzigd item), itemChanges en feedbackNew. Verder activeUsers (accounts die aan staan), boards (borden die niet gearchiveerd of verwijderd zijn), feedback (open, failed, resolvedLast4Weeks) Alleen totalen: nooit iets per persoon.",
    input: z.object({}),
    write: false,
    adminOnly: true,
    run: async (user) => (await import("@/lib/usage")).usageStatistics(user),
  }),
  tool({
    name: "admin_set_user_active",
    description: "Beheer: zet een account aan of uit.",
    input: z.object({ person, active: z.boolean() }),
    write: true,
    adminOnly: true,
    run: async (user, i) => {
      const all = await db.select({ id: users.id, email: users.email, name: users.name }).from(users);
      const n = i.person.trim().toLowerCase();
      const hit = all.find((u) => u.id === i.person || u.email.toLowerCase() === n || u.name.toLowerCase() === n);
      if (!hit) throw new AccessError(`Gebruiker "${i.person}" niet gevonden.`);
      await admin.setUserActive(user, hit.id, i.active);
      return { ok: true };
    },
  }),
  tool({
    name: "admin_set_team_member",
    description: "Beheer: voeg iemand toe aan een team, wijzig diens niveau of haal hem eruit (level null). Alleen in ruimtes waar je zelf volledige toegang hebt.",
    input: z.object({ spaceId: uuid, person, level: level.nullable() }),
    write: true,
    adminOnly: true,
    run: async (user, i) => (await admin.setTeamMember(user, i.spaceId, await colleagueId(i.person), i.level), { ok: true }),
  }),
  tool({
    name: "admin_list_test_users",
    description:
      "Beheer: de testgebruikers voor Bekijk als (naam en rechten, zonder login). Bekijk als zelf kan alleen in de app, niet via de API.",
    input: z.object({}),
    write: false,
    adminOnly: true,
    run: async (user) => (await import("@/lib/test-users")).listTestUsers(user),
  }),
  tool({
    name: "admin_create_test_user",
    description:
      "Beheer: maak een testgebruiker (naam, eventueel beheerder, en lid van teams waar je zelf volledige toegang hebt). Hij kan niet inloggen; een beheerder bekijkt Homebase als hem via Beheer, Bekijk als.",
    input: z.object({
      name: z.string().min(1).max(80),
      isAdmin: z.boolean().optional(),
      teams: z.array(z.object({ spaceId: uuid, level })).max(20).optional(),
    }),
    write: true,
    adminOnly: true,
    run: async (user, i) => (await import("@/lib/test-users")).createTestUser(user, i),
  }),
  tool({
    name: "admin_set_lab",
    description:
      "Beheer: zet een functie in Homebase Labs aan of uit. fase: uit (niemand), testers (alleen de testers) of iedereen (iedereen behalve wie hem zelf uitzette). testers vervangt de lijst testers (id, e-mailadres of naam; ook testgebruikers, zodat je met Bekijk als beide toestanden ziet). uit vervangt de lijst van wie hem voor zichzelf uitzette. nieuw: krijgt een nieuw account de functie meteen (telt alleen bij zijbalk-per-team). Wat je weglaat, blijft. Komt in het beheerlog. Geeft de nieuwe stand terug.",
    input: z.object({
      flag: labFlag,
      fase: z.enum(LAB_FASES).optional(),
      testers: z.array(person).max(500).optional(),
      uit: z.array(person).max(500).optional(),
      nieuw: z.boolean().optional(),
    }),
    write: true,
    adminOnly: true,
    run: async (user, i) => {
      const labs = await import("@/lib/labs");
      const ids = async (refs?: string[]) => (refs ? Promise.all(refs.map(labPersonId)) : undefined);
      await labs.zetLab(user, i.flag, { fase: i.fase, testers: await ids(i.testers), uit: await ids(i.uit), nieuw: i.nieuw });
      return (await labs.labsOverzicht(user)).find((l) => l.flag === i.flag);
    },
  }),
];

/** Een gebruiker voor Labs: een collega of een testgebruiker (die staan niet in list_colleagues), op id, e-mail of naam. */
async function labPersonId(ref: string): Promise<string> {
  const all = await db.select({ id: users.id, email: users.email, name: users.name }).from(users).where(eq(users.active, true));
  const n = ref.trim().toLowerCase();
  const byId = all.find((u) => u.id === ref) ?? all.find((u) => u.email.toLowerCase() === n);
  if (byId) return byId.id;
  const named = all.filter((u) => u.name.trim().toLowerCase() === n);
  if (named.length === 1) return named[0].id;
  throw new AccessError(named.length ? `Meerdere collega's heten "${ref}"; gebruik het e-mailadres of id.` : `Collega "${ref}" niet gevonden.`);
}

export function toolsFor(user: CurrentUser): Tool[] {
  return TOOLS.filter((t) => (!t.adminOnly || user.isAdmin) && (t.name !== "admin_usage" || usageEnabled()));
}

export class ToolError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** Voert een tool uit namens `user`. Fouten van de gebruiker (rechten, invoer) komen terug als ToolError. */
export async function runTool(user: CurrentUser, name: string, args: unknown): Promise<unknown> {
  const t = toolsFor(user).find((x) => x.name === name);
  if (!t) throw new ToolError(`Onbekende tool "${name}".`, 404);
  const parsed = t.input.safeParse(args ?? {});
  if (!parsed.success) throw new ToolError(`Ongeldige invoer: ${z.prettifyError(parsed.error)}`);
  void (await import("@/lib/usage")).recordActive(user.id, "api");
  try {
    // R32: binnen de API-scope blijven afgeschermde ruimtes en borden dicht, en vallen ze uit elk antwoord weg.
    return await runViaApi(async () => {
      const out = await t.run(user, parsed.data);
      return stripBlocked(out, await apiBlockedIds());
    });
  } catch (e) {
    if (e instanceof AccessError) throw new ToolError(e.message || "Geen toegang.", 403);
    if (e instanceof FeedbackError) throw new ToolError(e.message, e.status);
    if (e instanceof z.ZodError) throw new ToolError(`Ongeldige invoer: ${z.prettifyError(e)}`);
    throw e;
  }
}

/** JSON Schema voor de invoer van een tool (MCP inputSchema en OpenAPI). */
export function inputSchema(t: Tool): Record<string, unknown> {
  const { $schema: _s, ...schema } = z.toJSONSchema(t.input, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  return schema;
}

/** Focus leesbaar voor de API en MCP: fase in woorden, resterende tijd als klok, focustijd als "1u 40m". */
function focusView(f: import("@/lib/focus").FocusSnapshot) {
  const m = focusModel;
  const now = Date.parse(f.serverNow);
  const t = f.timer;
  return {
    timer: t
      ? {
          mode: t.mode,
          phase: m.PHASE_LABELS[t.phase],
          minutes: t.minutes,
          running: Boolean(t.startedAt) && !t.pausedAt,
          paused: Boolean(t.pausedAt),
          waiting: !t.startedAt,
          startedAt: t.startedAt,
          remaining: t.startedAt && t.minutes !== null ? m.formatClock(m.remainingMs(t, now) ?? 0) : null,
          elapsed: t.startedAt ? m.formatClock(m.elapsedMs(t, now)) : null,
          task: f.task,
          pomosSinceLongBreak: t.cycle,
        }
      : null,
    stats: { ...f.stats, todayFocus: m.formatFocusTime(f.stats.todaySeconds), totalFocus: m.formatFocusTime(f.stats.totalSeconds) },
    settings: f.settings,
  };
}
