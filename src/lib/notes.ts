import "server-only";
import { t } from "./teksten";
import { reminderOf, remindersFor, setReminder, shiftReminders } from "./reminders";
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { itemActivity, pageGrants, pageTeamGrants, pages, spaces, users } from "@/db/schema";
import { AccessError, batchPageAccess, ensurePrivateSpace, getPageAccess, getPageAccessCached, requirePageLevel, type CurrentUser, type PageAccess } from "./access";
import { createDatabase, createRow, deleteRow, getDatabaseRows, getDatabaseInfo, getDatabaseSelection, loadSchema, rowExists, rowPreviews, rowsLinkedTo, saveSchema, updateRow, type Task } from "./databases";
import { can } from "./permissions";
import { isBoard } from "./board-model";
import { personalDatabases, type PersonalDatabases } from "./personal";
import { eigenarenVanLijsten, gedeeldMetMij, paginasMetMij, vanCollega, type GedeeldePagina } from "./gedeeld";
import { lijstenMetMij, mijnGedeeldeLijsten, notitiesViaLijsten, samenGedeeld, type GedeeldeLijst } from "./lijst-delen";
import { isGedeeldeLijst, metLijst, type Ontvanger } from "./lijst-delen-model";
import { writeContent } from "./api/content";
import { kort } from "./datum";
import { toPrefixQuery } from "./search";
import { DOOR_MIJ_GEDEELD, gevondenZin, isNotitieSjabloon, notitieUitSjabloon, notitiesIn, perCollega, RECENT, staatInNotities, zoekWoorden, type NotitieSjabloon } from "./notities-model";
import { localParts } from "./automation-model";
import { dbSchemaSchema } from "./db-validation";
import { firstOfType, isNotesDatabase, isSubitemRow, schemaForLevel, newId, noteListProperty, notePinProperty, notesViewOf, PIN_PROPERTY_NAME, type Color, type DbSchema, type Property, type Props, type View } from "./db-model";
import {
  DONE_PROPERTY_NAME,
  DUE_PROPERTY_NAME,
  filterItems,
  listKind,
  noteDoneProperty,
  noteDueProperty,
  notePriorityProperty,
  notesItems,
  priorityOptions,
  priorityValue,
  PRIORITY_NAMES,
  PRIORITY_PROPERTY_NAME,
  REPEAT_PROPERTY_NAME,
  dueDay,
  formatRepeat,
  nextDue,
  anchoredRepeat,
  noteRepeatProperty,
  parseRepeat,
  repeatLabel,
  type Priority,
  ASSIGNED_LIST,
  SHARED_LIST,
  CALENDAR_LIST,
  statusDueProperty,
  TODO_LIST,
  todoItems,
  moveFolder,
  moveListOption,
  type ListMove,
  type NoteItem,
  type ItemKind,
  type SmartKey,
  LABELS_PROPERTY_NAME,
  PARENT_PROPERTY_NAME,
  noteLabelsProperty,
  noteParentProperty,
  subtasksByParent,
  noteCounts,
} from "./notes-model";

/**
 * Notities als eigen scherm (/notities), in de stijl van TickTick: snel en simpel. De notities zelf zijn gewoon rijen
 * in een database (standaard je eigen "Notities"), zodat tabel, bord, zoeken, delen, API en MCP blijven werken.
 */

/** De database waarin /notities werkt: een gekozen notitiedatabase, anders die van jezelf (gevonden of nieuw gemaakt). */

/** De kolommen die voor deze rij gelden: een subitem op een bord heeft eigen kolommen (status, deadline). */
function rowSchema(data: { schema: DbSchema; rows: { id: string; props: Props }[] }, id: string): DbSchema {
  return schemaForLevel(data.schema, isSubitemRow(data.schema, data.rows.find((r) => r.id === id)?.props));
}

export async function notesDatabaseFor(user: CurrentUser, requested?: string | null, opts: { create?: boolean } = { create: true }): Promise<string> {
  if (requested) {
    const access = await getPageAccess(user, requested);
    if (access.page.kind !== "database" || access.page.deletedAt) throw new AccessError(t("notities.geenBord"));
    return requested;
  }
  const me = await db.query.users.findFirst({ where: eq(users.id, user.id), columns: { notesPageId: true } });
  if (me?.notesPageId) {
    const ok = await getPageAccess(user, me.notesPageId).then(
      (a) => a.page.kind === "database" && !a.page.deletedAt,
      () => false,
    );
    if (ok) return me.notesPageId;
  }
  // Nog niet bekend (accounts van vóór 1.24, of de database is weg): eerst zoeken in je privé-ruimte, dan maken.
  const space = await ensurePrivateSpace(user);
  const candidates = await db
    .select({ id: pages.id, title: pages.title })
    .from(pages)
    .where(and(eq(pages.spaceId, space.id), eq(pages.kind, "database"), isNull(pages.deletedAt)))
    .orderBy(asc(pages.createdAt));
  const found = candidates.find((c) => c.title.trim().toLowerCase() === "notities") ?? candidates.find((c) => isNotesDatabase(c.title));
  if (!found && !opts.create) throw new AccessError("Je hebt nog geen Notities. Open Notities in Homebase, of maak er een met create_database.");
  const id = found?.id ?? (await createDatabase(user, { spaceId: space.id }, { title: "Notities", template: "notities" })).id;
  await db.update(users).set({ notesPageId: id }).where(eq(users.id, user.id));
  return id;
}

/** Je persoonlijke To Do (voor het scherm Notities & taken), of null als die er niet (meer) is. */
export async function todoDatabaseFor(user: CurrentUser): Promise<string | null> {
  return (await personalDatabases(user)).todo;
}


/**
 * Wat voor database dit voor jou is: je Notities, je eigen To Do of Kalender (status), of iets van het team. Een
 * andere notitiedatabase (geopend met ?db=) werkt als Notities als hij geen status heeft en als notitiedatabase te
 * herkennen is (naam of TickTick-weergave). Een vinkje "Klaar" alleen maakt er geen notitiedatabase van: dat staat
 * ook op borden van het team, en daar komen geen velden van ons bij.
 */
async function roleOf(user: CurrentUser, dbId: string, known?: NoteDatabase): Promise<"notes" | "own" | "team"> {
  const p = await personalDatabases(user);
  if (dbId === p.notes) return "notes";
  if (dbId === p.todo || dbId === p.calendar) return "own";
  const { schema, title } = known ?? await getDatabaseInfo(user, dbId);
  if (firstOfType(schema, "status")) return "team";
  return looksLikeNotes(schema, title) ? "notes" : "team";
}

/** Te herkennen als notitiedatabase: aan de weergave of de naam. */
const looksLikeNotes = (schema: DbSchema, title: string) => schema.views.some((v) => v.type === "ticktick") || isNotesDatabase(title);

const SMART_NAMES: Record<string, SmartKey | typeof RECENT | typeof DOOR_MIJ_GEDEELD> = {
  alles: "all", vandaag: "today", "volgende 7 dagen": "week", week: "week", "postvak in": "inbox", "zonder lijst": "inbox", vastgezet: "pinned", voltooid: "done",
  "toegewezen aan mij": "assigned", toegewezen: "assigned", gedeeld: "shared", "gedeeld met mij": "shared", recent: RECENT, "door mij gedeeld": DOOR_MIJ_GEDEELD,
};
const PAGINA_SOORT = { pagina: "page", dashboard: "dashboard", bord: "board", tabel: "database", item: "item" } as const;
const kortItem = (i: NoteItem) => ({ id: i.id, title: i.title || t("item.naamloos"), type: i.kind, done: i.kind === "task" ? i.done : undefined, sharedWith: i.sharedWith, updatedAt: i.updatedAt });

/** Toegewezen taken (borden en gedeelde databases) als items, als je die wilt zien. */
export async function assignedItems(user: CurrentUser, personal?: PersonalDatabases): Promise<NoteItem[]> {
  const { myTasks } = await import("./databases");
  return (await myTasks(user, { onlyAssigned: true, personal })).map(assignedItem);
}
export function assignedItem(t: Task): NoteItem {
  const at = t.updatedAt ?? new Date().toISOString();
  return {
    id: t.id,
    title: t.title,
    source: "assigned",
    listId: ASSIGNED_LIST,
    dbId: t.databaseId,
    kind: "task",
    due: t.day ? t.day + (t.time ? `T${t.time}` : "") : null,
    done: false,
    pinned: false,
    createdAt: t.createdAt ?? at,
    updatedAt: at,
    tag: { name: t.databaseTitle || "Database", color: (t.statusColor as Color | null) ?? "gray" },
    priority: 0,
    reminder: null,
    repeat: null,
    editable: t.canEdit,
  };
}

/**
 * Gedeelde notities en to-do's (de slimme lijst Gedeeld). `items`: wat collega's uit hun eigen Notities, To Do of
 * Kalender en taken met jou delen; je kunt niet bij hun lijst, alleen bij dat ene item. Dezelfde betekenis van
 * "gedeeld met mij" als de zijbalk (src/lib/gedeeld.ts). `mine`: welke van je eigen items je hebt gedeeld, en met wie.
 */
export async function sharedNotes(user: CurrentUser, personal?: PersonalDatabases): Promise<SharedNotes> {
  const [shared, viaLijst, lijsten, own, paginas] = await Promise.all([gedeeldMetMij(user), notitiesViaLijsten(user), lijstenMetMij(user), personal ?? personalDatabases(user), paginasMetMij(user)]);
  const level = samenGedeeld(shared.filter((p) => p.kind === "row" && p.note), viaLijst);
  const granted = level.size
    ? await db
        .select({ id: pages.id, parentId: pages.parentId, title: pages.title, props: pages.props, createdAt: pages.createdAt, updatedAt: pages.updatedAt, createdBy: pages.createdBy })
        .from(pages)
        .where(and(sql`${pages.id} = ANY(${sql.param([...level.keys()])}::uuid[])`, eq(pages.kind, "row"), isNull(pages.deletedAt)))
    : [];
  const parentIds = [...new Set(granted.flatMap((r) => (r.parentId ? [r.parentId] : [])))];
  const ownIds = [own.notes, own.todo, own.calendar].filter((x): x is string => Boolean(x));
  const [owners, parents, mineRows, mineTeams, mijnLijsten, vanAnderen] = await Promise.all([
    eigenarenVanLijsten(parentIds),
    parentIds.length
      ? db.select({ id: pages.id, dbSchema: pages.dbSchema }).from(pages).where(and(inArray(pages.id, parentIds), eq(pages.kind, "database"), isNull(pages.deletedAt)))
      : Promise.resolve([]),
    ownIds.length
      ? db
          .select({ pageId: pageGrants.pageId, id: users.id, name: users.name })
          .from(pageGrants)
          .innerJoin(pages, eq(pages.id, pageGrants.pageId))
          .innerJoin(users, eq(users.id, pageGrants.userId))
          .where(and(inArray(pages.parentId, ownIds), eq(pages.kind, "row"), isNull(pages.deletedAt)))
          .orderBy(asc(users.name))
      : Promise.resolve([]),
    // Gedeeld met een team (V2): de teamnaam telt als één ontvanger.
    ownIds.length
      ? db
          .select({ pageId: pageTeamGrants.pageId, name: spaces.name })
          .from(pageTeamGrants)
          .innerJoin(pages, eq(pages.id, pageTeamGrants.pageId))
          .innerJoin(spaces, eq(spaces.id, pageTeamGrants.spaceId))
          .where(and(inArray(pages.parentId, ownIds), eq(pages.kind, "row"), isNull(pages.deletedAt), isNull(spaces.deletedAt)))
          .orderBy(asc(spaces.name))
      : Promise.resolve([]),
    mijnGedeeldeLijsten(own.notes),
    // Wat een collega in je eigen lijst zette: met de naam van de maker erbij.
    own.notes
      ? db
          .select({ pageId: pages.id, id: users.id, name: users.name })
          .from(pages)
          .innerJoin(users, eq(users.id, pages.createdBy))
          .where(and(eq(pages.parentId, own.notes), eq(pages.kind, "row"), isNull(pages.deletedAt), ne(pages.createdBy, user.id)))
      : Promise.resolve([]),
  ]);
  const schemaByParent = new Map(parents.map((p) => [p.id, dbSchemaSchema.parse(p.dbSchema)]));
  const makerNaam = new Map((await makersVan(granted.map((r) => r.createdBy))).map((u) => [u.id, u.name]));
  const items: NoteItem[] = [];
  for (const r of granted) {
    if (!r.parentId) continue;
    const owner = owners.get(r.parentId);
    const schema = schemaByParent.get(r.parentId);
    if (!owner || owner.id === user.id || !schema) continue; // geen notitie of to-do van een collega
    const row = { id: r.id, title: r.title, props: (r.props as Props | null) ?? {}, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() };
    const [item] = owner.lijst === "notes" ? notesItems(schema, notesViewOf(schema), [row]) : todoItems(schema, [row]);
    if (!item) continue;
    const deling = level.get(r.id)!;
    items.push({
      ...item, source: "shared", listId: SHARED_LIST, dbId: r.parentId, pinned: false, tag: { name: vanCollega(owner.name), color: "gray" },
      owner: { id: owner.id, name: owner.name }, editable: can.edit(deling.level),
      ...(deling.key ? { viaLijst: deling.key } : {}),
      ...(deling.key && r.createdBy !== owner.id ? { maker: { id: r.createdBy, name: makerNaam.get(r.createdBy) ?? "" } } : {}),
      ...(deling.key && r.createdBy === user.id && can.edit(deling.level) ? { zelfToegevoegd: true } : {}),
    });
  }
  const mine: Record<string, string[]> = {};
  const people: SharedPeople = {};
  for (const r of mineTeams) {
    (mine[r.pageId] ??= []).push(`Team ${r.name}`);
    (people[r.pageId] ??= []).push({ id: null, name: `Team ${r.name}` });
  }
  for (const r of mineRows) {
    (mine[r.pageId] ??= []).push(r.name);
    (people[r.pageId] ??= []).push({ id: r.id, name: r.name });
  }
  return { items, mine, people, lijsten, paginas, mijnLijsten, makers: Object.fromEntries(vanAnderen.map((r) => [r.pageId, { id: r.id, name: r.name }])) };
}

export interface SharedNotes {
  items: NoteItem[];
  /** Per eigen notitie de namen van wie hem los gedeeld kreeg. Via een lijst staat apart, in `mijnLijsten`. */
  mine: Record<string, string[]>;
  people: SharedPeople;
  /** Hele lijsten die collega's met jou delen. */
  lijsten: GedeeldeLijst[];
  /** Pagina's en borden die collega's met jou delen (NT-4). */
  paginas: GedeeldePagina[];
  /** Je eigen lijsten die je deelt (optie-id), en met wie. */
  mijnLijsten: Record<string, Ontvanger[]>;
  /** Eigen notities die een collega in je lijst zette: wie dat was. */
  makers: Record<string, { id: string; name: string }>;
}
export const GEEN_GEDEELD: SharedNotes = { items: [], mine: {}, people: {}, lijsten: [], paginas: [], mijnLijsten: {}, makers: {} };

const makersVan = async (ids: string[]) =>
  ids.length ? db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, [...new Set(ids)])) : [];
/** Per eigen notitie: met wie hij gedeeld is, met id voor de foto (een team heeft er geen). */
export type SharedPeople = Record<string, { id: string | null; name: string }[]>;

/**
 * Zoeken in de titel en de hele tekst van deze notities (NT, terugvinden), met de zin waarin het staat. Geef alleen
 * id's mee die de gebruiker al mag zien; hier zit geen rechtencontrole. Alle woorden moeten voorkomen, als begin of
 * midden van een woord, of met dezelfde stam (`search_vector`, zoals `searchPages`).
 */
async function zoekInNotities(ids: string[], query: string, limit = 200): Promise<Record<string, string>> {
  const woorden = zoekWoorden(query);
  const tsq = toPrefixQuery(query);
  if (!ids.length || !woorden.length || !tsq) return {};
  const tekst = sql`(${pages.title} || ' ' || ${pages.searchText})`;
  const like = (w: string) => sql`${tekst} ILIKE ${`%${w}%`}`;
  const rows = await db
    .select({ id: pages.id, text: pages.searchText })
    .from(pages)
    .where(and(sql`${pages.id} = ANY(${sql.param(ids)}::uuid[])`, isNull(pages.deletedAt), or(sql`${pages.searchVector} @@ to_tsquery('dutch', ${tsq})`, and(...woorden.map(like)))))
    .orderBy(desc(pages.updatedAt))
    .limit(limit);
  return Object.fromEntries(rows.map((r) => [r.id, gevondenZin(r.text, query)]));
}

/** Het zoekveld van Notities: je eigen notities en wat met je gedeeld is. Per gevonden notitie de zin (leeg = in de titel). */
export async function searchNotes(user: CurrentUser, query: string): Promise<Record<string, string>> {
  const q = query.trim().slice(0, 200);
  if (!zoekWoorden(q).length) return {};
  const [{ notes }, shared, viaLijst] = await Promise.all([personalDatabases(user), gedeeldMetMij(user), notitiesViaLijsten(user)]);
  const own = notes ? await db.select({ id: pages.id }).from(pages).where(and(eq(pages.parentId, notes), eq(pages.kind, "row"), isNull(pages.deletedAt), isNull(pages.archivedAt))) : [];
  return zoekInNotities([...new Set([...own.map((r) => r.id), ...shared.filter((p) => p.kind === "row" && p.note).map((p) => p.id), ...viaLijst.keys()])], q);
}

/** De rij én de leesrechten op de lijst. Bij een los gedeeld item blijven
 * alleen de bestaande bewerkingen voor gedeelde notities beschikbaar. */
async function noteForChange(user: CurrentUser, id: string, copyId?: string) {
  const { page } = await getPageAccess(user, id);
  if (page.kind !== "row" || !page.parentId) throw new AccessError(t("notities.geenNotitie"));
  const dbId = page.parentId;
  const selection = [page];
  if (copyId) {
    const { page: copy } = await getPageAccess(user, copyId);
    if (copy.kind !== "row" || copy.parentId !== dbId) throw new AccessError(t("notities.ongedaanFout"));
    selection.push(copy);
  }
  const data = await getDatabaseSelection(user, dbId, selection).catch(e => {
    if (e instanceof AccessError) return null;
    throw e;
  });
  if (data && !data.rows.some(row => row.id === page.id)) throw new AccessError(t("notities.taakWeg"));
  return { dbId, data };
}

/**
 * Een gedeelde notitie of to-do van een collega aanpassen: titel, afvinken en deadline (met de velden die de
 * eigenaar al heeft). Lijst, vastzetten, prioriteit en herhaling horen bij de eigenaar. Je herinnering is van jou.
 */
async function updateSharedItem(
  user: CurrentUser,
  id: string,
  dbId: string,
  input: { title?: string; done?: boolean; deadline?: string | null; list?: string | null; pinned?: boolean; priority?: PriorityName; reminder?: string | null; repeat?: string | null },
) {
  if (input.list !== undefined || input.pinned !== undefined || input.priority !== undefined || input.repeat !== undefined)
    throw new AccessError("Deze notitie is met je gedeeld: de lijst, vastzetten, prioriteit en herhaling stelt de eigenaar in.");
  const schema = await loadSchema(dbId);
  const status = firstOfType(schema, "status");
  const props: Props = {};
  if (input.done !== undefined) {
    const target = status?.options?.find((o) => o.group === (input.done ? "done" : "todo"));
    const box = noteDoneProperty(schema);
    if (status && target) props[status.id] = target.id;
    else if (box) props[box.id] = input.done;
    else throw new AccessError("Deze notitie kan niet worden afgevinkt. Vraag de eigenaar om er een taak van te maken.");
  }
  if (input.deadline !== undefined) {
    const due = status ? statusDueProperty(schema) : noteDueProperty(schema);
    if (!due) throw new AccessError("Deze notitie heeft geen deadline. Vraag de eigenaar om er een taak van te maken.");
    props[due.id] = deadlineValue(input.deadline);
  }
  await updateRow(user, id, { ...(input.title !== undefined ? { title: input.title } : {}), props });
  if (input.reminder !== undefined) await setReminder(user, id, input.reminder);
  return { ok: true };
}

/**
 * Notities en taken voor de API en MCP, net als op het scherm: je notities plus (standaard) je To Do, Kalender en
 * taken, en de taken die je op borden zijn toegewezen (als dat aan staat).
 */
export async function listNotes(user: CurrentUser, opts: { databaseId?: string; list?: string; query?: string; limit?: number; kind?: ItemKind } = {}) {
  if (!opts.databaseId) await (await import("./notes-migrate")).migrateOldTaskLists(user);
  const personal = opts.databaseId ? null : await personalDatabases(user);
  const databaseId = personal?.notes ?? await notesDatabaseFor(user, opts.databaseId, { create: false });
  const ids = [databaseId, personal?.todo, personal?.calendar].filter((id): id is string => Boolean(id));
  const [sources, assigned, shared] = await Promise.all([
    getDatabaseRows(user, ids),
    personal?.showAssigned ? assignedItems(user, personal) : [],
    personal ? sharedNotes(user, personal) : GEEN_GEDEELD,
  ]);
  const data = sources[databaseId];
  if (!data) throw new AccessError(t("notities.geenBord"));
  const todo = personal?.todo ? sources[personal.todo] : null;
  const calendar = personal?.calendar ? sources[personal.calendar] : null;
  const view = notesViewOf(data.schema);
  const listProp = noteListProperty(data.schema, view);
  const options = listProp?.options ?? [];
  const folders = listProp?.folders ?? [];
  const items = [
    ...notesItems(data.schema, view, data.rows),
    ...(todo ? todoItems(todo.schema, todo.rows, TODO_LIST, todo.id) : []),
    ...(calendar ? todoItems(calendar.schema, calendar.rows, CALENDAR_LIST, calendar.id) : []),
    ...assigned,
    ...shared.items,
  ].map((i) => ({ ...(shared.mine[i.id] ? { ...i, sharedWith: shared.mine[i.id], sharedPeople: shared.people[i.id] } : i), ...(i.source === "notes" && shared.makers[i.id] ? { maker: shared.makers[i.id] } : {}) }))
    .map((i) => metLijst(i, shared.mijnLijsten));
  const today = localToday();
  const extraLists = [
    ...(todo ? [{ key: TODO_LIST, name: todo.title || "To Do" }] : []),
    ...(calendar ? [{ key: CALENDAR_LIST, name: calendar.title || "Kalender en taken" }] : []),
  ];

  const labelOptions = noteLabelsProperty(data.schema)?.options ?? [];
  const labelName = (id: string) => labelOptions.find((o) => o.id === id)?.name ?? null;
  let key = "all";
  const wanted = opts.list?.trim().toLowerCase();
  if (wanted?.startsWith("#")) {
    // Een label (#35): "#klant".
    const label = labelOptions.find((o) => o.name.toLowerCase() === wanted.slice(1));
    if (!label) throw new AccessError(`Label "${opts.list}" bestaat niet. Labels: ${labelOptions.map((o) => `#${o.name}`).join(", ") || "nog geen"}.`);
    key = `label:${label.id}`;
  } else if (wanted?.startsWith("gedeeld:")) {
    // Een lijst van een collega (ref uit sharedLists).
    if (!shared.lijsten.some((l) => l.key === opts.list!.trim())) throw new AccessError(t("lijstDelen.wegOfTaken"));
    key = opts.list!.trim();
  } else if (wanted) {
    const opt = options.find((o) => o.name.toLowerCase() === wanted);
    const folder = folders.find((f) => f.name.toLowerCase() === wanted);
    const extra = extraLists.find((l) => l.name.toLowerCase() === wanted);
    if (opt) key = `list:${opt.id}`;
    else if (extra) key = extra.key;
    else if (SMART_NAMES[wanted] === "assigned" && !personal?.showAssigned)
      throw new AccessError("Taken van borden en gedeelde borden staan uit. Zet ze aan met update_settings (showAssigned: true).");
    else if (SMART_NAMES[wanted]) key = SMART_NAMES[wanted];
    else if (folder) key = `folder:${folder.id}`;
    else
      throw new AccessError(
        `Lijst "${opts.list}" bestaat niet. Kies uit: ${["Recent", "Vandaag", "Volgende 7 dagen", "Postvak In", "Vastgezet", ...(personal?.showAssigned ? ["Toegewezen aan mij"] : []), "Gedeeld", "Door mij gedeeld", "Voltooid", ...extraLists.map((l) => l.name), ...options.map((o) => o.name), ...folders.map((f) => f.name)].join(", ")}.`,
      );
  }
  // Recent en Door mij gedeeld zijn van het scherm Notities (notities-model.ts); de rest is de bestaande indeling.
  const inScherm = items.filter(staatInNotities);
  const listed = (isGedeeldeLijst(key) ? items.filter((i) => i.viaLijst === key) : key === RECENT || key === DOOR_MIJ_GEDEELD
    ? notitiesIn(key === RECENT ? inScherm : items, key)
    : filterItems(items, key, today, (fid) => options.filter((o) => o.folder === fid).map((o) => o.id))
  ).filter((i) => !opts.kind || i.kind === opts.kind);
  const q = opts.query?.trim();
  // Zoeken gaat door de hele tekst, met de gevonden zin erbij (fragment). Leestekens alleen: dan op de titel.
  const hits = q ? await zoekInNotities(listed.map((i) => i.id), q, 1000) : undefined;
  const found = q && hits ? listed.filter((i) => i.id in hits || i.title.toLowerCase().includes(q.toLowerCase())) : listed;
  if (key === RECENT) found.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  else found.sort((a, b) => Number(b.pinned) - Number(a.pinned) || (a.due ?? "9999").localeCompare(b.due ?? "9999") || b.updatedAt.localeCompare(a.updatedAt));
  const result = found.slice(0, opts.limit ?? 100);
  const resultIds = result.map(i => i.id);
  const [mine, previews] = await Promise.all([remindersFor(user.id, resultIds), rowPreviews(resultIds)]);
  const counts = noteCounts(items, today, options);
  const subtasks = subtasksByParent(items);
  const titleOf = new Map(items.map((i) => [i.id, i.title || "Naamloos"]));
  const listName = (i: NoteItem) =>
    i.source === "assigned" ? (i.tag?.name ?? null) : i.source === "shared" ? null : (extraLists.find((l) => l.key === i.listId)?.name ?? options.find((o) => o.id === i.listId)?.name ?? null);
  return {
    databaseId,
    todoDatabaseId: todo?.id ?? null,
    calendarDatabaseId: calendar?.id ?? null,
    showAssigned: Boolean(personal?.showAssigned),
    title: data.title,
    folders: folders.map((f) => ({ name: f.name, lists: options.filter((o) => o.folder === f.id).map((o) => o.name) })),
    lists: [
      ...extraLists.map((l) => ({ name: l.name, type: "task" as const, color: null, folder: null, count: counts[l.key] ?? 0 })),
      ...options.map((o) => ({
        name: o.name,
        type: listKind(o),
        color: o.color,
        folder: folders.find((f) => f.id === o.folder)?.name ?? null,
        count: counts[`list:${o.id}`] ?? 0,
        // Een gedeelde lijst: met wie, en wat die mogen.
        ...(shared.mijnLijsten[o.id] ? { sharedWith: shared.mijnLijsten[o.id].map((p) => ({ name: p.name, level: p.level })) } : {}),
      })),
    ],
    labels: labelOptions.map((o) => ({ name: o.name, color: o.color, count: counts[`label:${o.id}`] ?? 0 })),
    // Dezelfde indeling als het scherm Notities: recent, per collega wat die deelde, en wat jij deelde.
    ...(personal
      ? {
          recent: notitiesIn(inScherm, RECENT).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 10).map(kortItem),
          sharedWithMe: perCollega(shared.items, [], shared.paginas).map((c) => ({
            sharedBy: c.name, count: c.aantal,
            items: shared.items.filter((i) => i.owner?.id === c.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(kortItem),
            pages: shared.paginas.filter((p) => p.owner.id === c.id).map((p) => ({ id: p.id, title: p.title || t("item.naamloos"), type: PAGINA_SOORT[p.soort], updatedAt: p.updatedAt })),
          })),
          sharedByMe: notitiesIn(items, DOOR_MIJ_GEDEELD).map(kortItem),
          // Hele lijsten van collega's: ref is wat add_note bij sharedList verwacht.
          sharedLists: shared.lijsten.map((l) => ({ ref: l.key, name: l.name, owner: l.owner.name, level: l.level, count: l.aantal, canAdd: can.edit(l.level) })),
        }
      : {}),
    total: found.length,
    notes: result.map((i) => ({
      id: i.id,
      title: i.title || "Naamloos",
      type: i.kind,
      list: listName(i),
      assigned: i.source === "assigned" || undefined,
      // Gedeeld: van wie (een notitie van een collega) of met wie (je eigen notitie).
      sharedBy: i.source === "shared" ? i.tag?.name.replace(/^Van /, "") : undefined,
      sharedWith: i.sharedWith,
      viaList: i.viaLijst ? shared.lijsten.find((l) => l.key === i.viaLijst)?.name : undefined,
      createdBy: i.maker?.name,
      deadline: i.due,
      done: i.kind === "task" ? i.done : undefined,
      priority: PRIORITY_NAMES[i.priority].toLowerCase(),
      reminder: mine[i.id] ?? null,
      repeat: i.repeat ? { rule: formatRepeat(i.repeat), label: repeatLabel(i.repeat, i.due) } : null,
      pinned: i.pinned,
      labels: i.labels?.length ? i.labels.map(labelName).filter((x): x is string => Boolean(x)) : undefined,
      // Subtaken (#36): bij een subtaak de hoofdtaak, bij een hoofdtaak de subtaken.
      parent: i.parentId && titleOf.has(i.parentId) ? { id: i.parentId, title: titleOf.get(i.parentId)! } : undefined,
      subtasks: subtasks.get(i.id)?.map((c) => ({ id: c.id, title: c.title || "Naamloos", done: c.done, deadline: c.due })),
      updatedAt: i.updatedAt,
      preview: previews[i.id] ?? "",
      // Alleen bij query: de zin waarin het staat; zonder fragment staat het in de titel.
      fragment: hits?.[i.id] || undefined,
    })),
  };
}

/** Velden die pas nodig zijn als je ze gebruikt (zoals op het scherm): Vastgezet, Deadline, Klaar. */
type Wanted = { name: string; type: Property["type"]; options?: Property["options"]; relation?: Property["relation"]; subitems?: boolean };
const PRIORITY_FIELD = (): Wanted => ({ name: PRIORITY_PROPERTY_NAME, type: "select", options: priorityOptions(() => newId("o")) });
const LABELS_FIELD: Wanted = { name: LABELS_PROPERTY_NAME, type: "multiSelect", options: [] };
const REPEAT_FIELD: Wanted = { name: REPEAT_PROPERTY_NAME, type: "text" };
/** Vandaag in Nederland (herhalingen rekenen in dezelfde tijd als herinneringen). */
const localToday = () => localParts(new Date()).day;

/** Een herhaling uit de API of MCP: een regel zoals FREQ=WEEKLY;BYDAY=MO, of null om te stoppen. */
function repeatText(value: string | null | undefined): string | null | undefined {
  if (value === undefined || value === null) return value;
  const rule = parseRepeat(value);
  if (!rule) throw new AccessError("Onbekende herhaling. Gebruik bijvoorbeeld FREQ=DAILY, FREQ=WEEKLY;BYDAY=MO,TH, FREQ=MONTHLY;INTERVAL=2 of FREQ=YEARLY (met ;FROM=DONE om vanaf het afvinken te rekenen).");
  return formatRepeat(rule);
}

type NoteDatabase = Awaited<ReturnType<typeof getDatabaseInfo>>;

/** Bij elkaar horende kolommen en labelopties in één keer bewaren. saveSchema controleert de
 * oorspronkelijke indeling opnieuw onder de schrijfvergrendeling, ook bij het toevoegen van een label. */
async function ensureNoteFields(user: CurrentUser, data: NoteDatabase, wanted: Wanted[], labels?: string[], color?: Color): Promise<DbSchema> {
  const missing = wanted.filter((w) => !data.schema.properties.some((p) => p.type === w.type && p.name.trim().toLowerCase() === w.name.toLowerCase()));
  if (missing.length && !data.canEditSchema) throw new AccessError("Je mag de kolommen van dit bord niet aanpassen.");
  let schema = data.schema;
  if (missing.length) {
    schema = { ...schema, properties: [...schema.properties, ...missing.map(field => ({ id: newId("p"), ...field }))] };
  }
  if (labels?.length) {
    const prop = noteLabelsProperty(schema)!;
    const options = prop.options ?? [];
    const existing = new Set(options.map(o => o.name.toLowerCase()));
    const names = labels.filter(name => !existing.has(name.toLowerCase()));
    if (names.length) {
      if (!data.canEditSchema) throw new AccessError(`Label "${names[0]}" bestaat niet, en je mag hier geen labels maken.`);
      const added = names.map((name, i) => ({ id: newId("o"), name, color: color ?? LABEL_COLORS[(options.length + i) % LABEL_COLORS.length] }));
      schema = { ...schema, properties: schema.properties.map(p => p === prop ? { ...p, options: [...options, ...added] } : p) };
    }
  }
  return schema === data.schema ? schema : saveSchema(user, data.id, schema, data.schema);
}

/** Het veld Hoofdtaak (#36): een relatie naar dezelfde database, zoals Hoofditem bij subitems op een bord. */
const PARENT_FIELD = (databaseId: string): Wanted => ({ name: PARENT_PROPERTY_NAME, type: "relation", relation: { databaseId }, subitems: true });

/** Labels zijn hoofdletterongevoelig. Bij dubbele invoer bepaalt de eerste spelling de naam. */
function labelNames(names: string[]) {
  const unique = new Map<string, string>();
  for (const raw of names) {
    const name = raw.trim().replace(/^#/, "").slice(0, 40);
    if (name && !unique.has(name.toLowerCase())) unique.set(name.toLowerCase(), name);
  }
  return [...unique.values()];
}

function labelProps(schema: DbSchema, names: string[]): Props {
  const prop = noteLabelsProperty(schema)!;
  const ids = new Map<string, string>();
  for (const o of prop.options ?? []) if (!ids.has(o.name.toLowerCase())) ids.set(o.name.toLowerCase(), o.id);
  return { [prop.id]: names.map(name => ids.get(name.toLowerCase())!) };
}
const LABEL_COLORS = ["blue", "green", "orange", "pink", "purple", "yellow", "red", "brown", "gray"] as const satisfies readonly Color[];
const TASK_FIELDS: Wanted[] = [
  { name: DUE_PROPERTY_NAME, type: "date" },
  { name: DONE_PROPERTY_NAME, type: "checkbox" },
];

const deadlineValue = (d: string | null | undefined) => (d ? { start: d } : null);
export type PriorityName = "hoog" | "middel" | "laag" | "geen";
const LEVEL: Record<PriorityName, Priority> = { hoog: 3, middel: 2, laag: 1, geen: 0 };

type Extras = { priority?: PriorityName; repeat?: string | null };

/** Zet alle ontbrekende velden tegelijk op het bord. Herinneringen zijn persoonlijk en hebben geen veld. */
function extraFields(input: Extras): Wanted[] {
  return [
    ...(input.priority !== undefined ? [PRIORITY_FIELD()] : []),
    ...(input.repeat !== undefined ? [REPEAT_FIELD] : []),
  ];
}

function extraProps(schema: DbSchema, input: Extras): Props {
  if (input.priority === undefined && input.repeat === undefined) return {};
  const props: Props = {};
  const prio = notePriorityProperty(schema);
  if (input.priority !== undefined && prio) props[prio.id] = priorityValue(prio, LEVEL[input.priority]);
  const rp = noteRepeatProperty(schema);
  if (input.repeat !== undefined && rp) props[rp.id] = repeatText(input.repeat) ?? null;
  return props;
}

/** De lijst waar een taak zonder lijst heen gaat: de eerste takenlijst in je Notities (of Postvak In). */
export function defaultTaskList(schema: DbSchema) {
  return noteListProperty(schema, notesViewOf(schema))?.options?.find((o) => listKind(o) === "task") ?? null;
}

type NewNote = {
  title: string;
  list?: string;
  deadline?: string | null;
  markdown?: string;
  pinned?: boolean;
  priority?: PriorityName;
  reminder?: string | null;
  repeat?: string | null;
  databaseId?: string;
  /** Labels op naam (#35); nieuwe komen erbij. Alleen in je Notities. */
  labels?: string[];
  /** Een subtaak maken onder deze taak (#36). */
  parentId?: string;
  /** De koppen van een sjabloon als inhoud (notities-model.ts); `markdown` gaat voor. */
  template?: NotitieSjabloon;
};

/** Notitie of taak maken, zoals snel toevoegen op het scherm (lijst op naam, je To Do of Kalender). */
export function addNote(user: CurrentUser, input: NewNote) {
  return createNote(user, input, false);
}

/** Wat snel toevoegen in deze lijst leest: in een notitielijst geen datums, en #labels alleen in je Notities. */
export async function noteReading(user: CurrentUser, input: { list?: string; databaseId?: string; parentId?: string }): Promise<{ datum: boolean; labels: boolean }> {
  if (input.parentId) return { datum: true, labels: true };
  const wanted = input.list?.trim().toLowerCase();
  const data = await getDatabaseInfo(user, await notesDatabaseFor(user, input.databaseId));
  const opt = wanted ? noteListProperty(data.schema, notesViewOf(data.schema))?.options?.find((o) => o.name.toLowerCase() === wanted) : undefined;
  const personal = wanted && !opt && wanted !== "postvak in" && !input.databaseId ? await personalDatabases(user) : null;
  const own = personal ? await Promise.all([personal.todo, personal.calendar].filter((x): x is string => Boolean(x)).map((d) => getDatabaseInfo(user, d))) : [];
  return { datum: !opt || listKind(opt) === "task", labels: !own.some((d) => d.title.toLowerCase() === wanted) };
}

/** De titel die bij een sjabloon hoort: notulen met de datum van vandaag. */
export const sjabloonTitel = (template: NotitieSjabloon) => notitieUitSjabloon(template, kort(localToday(), true)).title;

/**
 * Een nieuwe notitie met de koppen van een sjabloon (Notulen, Briefing, Brainstorm) of van een eigen sjabloon, zoals de
 * knop naast het invoerveld. `props`: de lijst en het label die open staan.
 */
export async function noteFromTemplate(user: CurrentUser, databaseId: string, template: string, props: Record<string, unknown>): Promise<{ id: string; title: string }> {
  if (!isNotitieSjabloon(template)) return (await import("./row-templates")).createFromTemplate(user, databaseId, template, props);
  const { title, markdown } = notitieUitSjabloon(template, kort(localToday(), true));
  const row = await createRow(user, databaseId, { title, props });
  await writeContent(user, row.id, { markdown, mode: "replace" });
  return row;
}

/** 'Snel iets erbij' kiest je oude To Do of anders de eerste takenlijst in Notities. `day` mag een tijd hebben (JJJJ-MM-DDTUU:MM). */
export function quickAddTask(user: CurrentUser, title: string, day: string | null, markdown?: string, priority?: PriorityName, repeat?: string | null) {
  return createNote(user, { title, deadline: day, markdown, priority, ...(repeat ? { repeat } : {}) }, true);
}

async function createNote(user: CurrentUser, input: NewNote, defaultTask: boolean) {
  if (input.parentId) return addSubtask(user, input.parentId, input);
  // Een herhalende taak heeft een deadline nodig; zonder is dat vandaag.
  if (input.repeat && !input.deadline) input = { ...input, deadline: localToday() };
  const databaseId = await notesDatabaseFor(user, input.databaseId);
  const [data, personal] = await Promise.all([
    getDatabaseInfo(user, databaseId),
    !input.databaseId && (defaultTask || input.list?.trim()) ? personalDatabases(user) : null,
  ]);
  const [todo, calendar] = await Promise.all([
    personal?.todo ? getDatabaseInfo(user, personal.todo) : null,
    personal?.calendar && !(defaultTask && personal.todo) ? getDatabaseInfo(user, personal.calendar) : null,
  ]);
  const list = defaultTask ? (todo?.title ?? defaultTaskList(data.schema)?.name) : input.list;
  const wanted = list?.trim().toLowerCase();
  const ownDb = wanted && [todo, calendar].find(d => d?.title.toLowerCase() === wanted);
  let row: { id: string };
  if (ownDb) {
    if (input.labels?.length) throw new AccessError("Labels kunnen alleen in je Notities, niet in je To Do of Kalender.");
    const date = statusDueProperty(ownDb.schema);
    const schema = await ensureNoteFields(user, ownDb, extraFields(input));
    const extra = extraProps(schema, input);
    row = await createRow(user, ownDb.id, { title: input.title, props: { ...(date && input.deadline ? { [date.id]: deadlineValue(input.deadline) } : {}), ...extra } });
  } else {
    const listProp = noteListProperty(data.schema, notesViewOf(data.schema));
    const opt = wanted && wanted !== "postvak in" ? listProp?.options?.find((o) => o.name.toLowerCase() === wanted) : undefined;
    if (wanted && wanted !== "postvak in" && !opt) throw new AccessError(`Lijst "${list}" bestaat niet. Maak hem eerst met manage_note_lists.`);
    const needsTask = Boolean(input.deadline) || listKind(opt) === "task";
    const labels = input.labels?.length ? labelNames(input.labels) : undefined;
    const schema = await ensureNoteFields(user, data, [
      ...(needsTask ? TASK_FIELDS : []),
      ...(input.pinned ? [{ name: PIN_PROPERTY_NAME, type: "checkbox" as const }] : []),
      ...extraFields(input),
      ...(labels ? [LABELS_FIELD] : []),
    ], labels);
    const props: Props = {};
    if (opt && listProp) props[listProp.id] = opt.id;
    const due = noteDueProperty(schema);
    if (input.deadline && due) props[due.id] = deadlineValue(input.deadline);
    const pin = notePinProperty(schema);
    if (input.pinned && pin) props[pin.id] = true;
    Object.assign(props, extraProps(schema, input));
    if (labels) Object.assign(props, labelProps(schema, labels));
    row = await createRow(user, databaseId, { title: input.title, props });
  }
  const markdown = input.markdown ?? (input.template ? notitieUitSjabloon(input.template, "").markdown : undefined);
  if (markdown) await writeContent(user, row.id, { markdown, mode: "replace" });
  if (input.reminder) await setReminder(user, row.id, input.reminder);
  return { id: row.id, url: `/notities?notitie=${row.id}` };
}

/**
 * Een subtaak (#36): een taak in dezelfde notitiedatabase, met het veld Hoofdtaak naar de taak erboven. Hij komt in
 * dezelfde lijst als de hoofdtaak. Een subtaak kan zelf geen subtaken hebben.
 */
export async function addSubtask(
  user: CurrentUser,
  parentId: string,
  input: { title: string; deadline?: string | null; markdown?: string; priority?: PriorityName; reminder?: string | null; repeat?: string | null; labels?: string[] },
) {
  const access = await getPageAccess(user, parentId);
  if (access.page.kind !== "row" || !access.page.parentId) throw new AccessError("Een subtaak hoort onder een taak in je Notities.");
  const databaseId = access.page.parentId;
  const data = await getDatabaseSelection(user, databaseId, [access.page]);
  if ((await roleOf(user, databaseId, data)) !== "notes") throw new AccessError(t("notities.subtaakBord"));
  const parent = data.rows[0];
  if (!parent) throw new AccessError(t("notities.taakWeg"));
  const existing = noteParentProperty(data.schema);
  const grand = existing && parent.props[existing.id];
  if (Array.isArray(grand) && grand[0] && await rowExists(databaseId, grand[0])) throw new AccessError(t("notities.subtaakNiveau"));
  const labels = input.labels?.length ? labelNames(input.labels) : undefined;
  const schema = await ensureNoteFields(user, data, [
    PARENT_FIELD(databaseId), ...TASK_FIELDS, ...extraFields(input), ...(labels ? [LABELS_FIELD] : []),
  ], labels);
  const props: Props = { [noteParentProperty(schema)!.id]: [parentId] };
  const listProp = noteListProperty(schema, notesViewOf(schema));
  if (listProp && parent.props[listProp.id]) props[listProp.id] = parent.props[listProp.id];
  const due = noteDueProperty(schema);
  if (input.deadline && due) props[due.id] = deadlineValue(input.deadline);
  Object.assign(props, extraProps(schema, input));
  if (labels) Object.assign(props, labelProps(schema, labels));
  const row = await createRow(user, databaseId, { title: input.title, props });
  if (input.markdown) await writeContent(user, row.id, { markdown: input.markdown, mode: "replace" });
  if (input.reminder) await setReminder(user, row.id, input.reminder);
  return { id: row.id, parentId, url: `/notities?notitie=${row.id}` };
}

/** De subtaken van één notitie of to-do, voor het itempaneel en de losse pagina (#51). */
export interface SubtaskBlock {
  items: NoteItem[];
  /** Mag je subtaken toevoegen en afvinken? */
  canEdit: boolean;
}

/**
 * Subtaken bij een rij, zonder de hele database te laden. null = hier horen geen subtaken: een item op een bord (dat
 * heeft subitems), een taak die zelf een subtaak is, of een los gedeelde notitie waarvan je de lijst niet mag openen.
 */
export async function subtasksOf(user: CurrentUser, rowId: string): Promise<SubtaskBlock | null> {
  return subtasksForPage(user, await getPageAccessCached(user, rowId));
}

/** De itempagina en het paneel hebben de bovenliggende database al gelezen. */
export async function subtasksForPage(user: CurrentUser, access: PageAccess): Promise<SubtaskBlock | null> {
  const { page, level } = access;
  if (page.kind !== "row" || !page.parentId || page.deletedAt) return null;
  const databaseId = page.parentId;
  const parent = access.ancestors.at(-1);
  const source = parent?.kind === "database" && parent.id === databaseId ? parent : null;
  if (isBoard(source?.dbSchema)) return null;
  const schema = source ? dbSchemaSchema.parse(source.dbSchema) : await loadSchema(databaseId);
  if (schema.board) return null;
  const own = (await personalDatabases(user)).notes === databaseId;
  if (!own && firstOfType(schema, "status")) return null;
  const db = await getPageAccessCached(user, databaseId).catch((e) => {
    if (e instanceof AccessError) return null;
    throw e;
  });
  if (!db || (!own && !looksLikeNotes(schema, db.page.title))) return null;
  const canEdit = can.edit(level);
  const parentProp = noteParentProperty(schema);
  if (!parentProp) return { items: [], canEdit };
  const parentId = ((page.props as Props | null)?.[parentProp.id] as string[] | null | undefined)?.[0];
  if (parentId && (await rowExists(databaseId, parentId))) return null;
  const items = notesItems(schema, notesViewOf(schema), await rowsLinkedTo(databaseId, parentProp.id, page.id));
  return { items: items.sort((a, b) => a.createdAt.localeCompare(b.createdAt)), canEdit };
}

// ---------------------------------------------------------------------------------------------
// To-do's bij een item (1.50)
// ---------------------------------------------------------------------------------------------

/**
 * Een eigen to-do kan bij een item horen ("Campagne Q2 voorbereiden" op een bord, met jouw to-do's eronder). De
 * koppeling staat op de to-do zelf (pages.for_item_id), in je eigen database: het bord laadt niets extra's en je
 * teamgenoten zien er niets van. Wie het item niet (meer) mag zien, ziet ook de koppeling niet.
 */

/** De namen van items die je mag zien (verwijderd of afgeschermd valt weg), in één ronde plus één rechtencheck. */
export async function visibleItemTitles(user: CurrentUser, ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  const out = new Map<string, string>();
  if (!unique.length) return out;
  const [found, levels] = await Promise.all([
    db.select({ id: pages.id, title: pages.title }).from(pages).where(and(inArray(pages.id, unique), eq(pages.kind, "row"), isNull(pages.deletedAt))),
    batchPageAccess(user, unique),
  ]);
  for (const f of found) if (levels.has(f.id)) out.set(f.id, f.title || "Naamloos");
  return out;
}

/** Een item waar een eigen to-do bij kan horen: een rij op een bord of in een database van het team die je mag zien. */
async function itemForTodo(user: CurrentUser, itemId: string): Promise<{ id: string; title: string }> {
  const access = await getPageAccess(user, itemId).catch(() => null);
  if (!access || access.page.kind !== "row" || !access.page.parentId || access.page.deletedAt) throw new AccessError("Dit item bestaat niet, of je mag het niet zien.");
  if ((await roleOf(user, access.page.parentId)) !== "team") throw new AccessError("Een to-do kan alleen bij een item op een bord horen.");
  return { id: itemId, title: access.page.title || "Naamloos" };
}

/** Een to-do uit je eigen Notities, To Do of Kalender en taken, die je mag aanpassen. */
async function ownTodo(user: CurrentUser, todoId: string) {
  const access = await getPageAccess(user, todoId);
  const p = await personalDatabases(user);
  const own = [p.notes, p.todo, p.calendar].filter((x): x is string => Boolean(x));
  if (access.page.kind !== "row" || !access.page.parentId || !own.includes(access.page.parentId) || access.page.deletedAt)
    throw new AccessError("Alleen je eigen to-do's kun je bij een item zetten.");
  if (!can.edit(access.level)) throw new AccessError("Je mag deze to-do niet aanpassen.");
}

/** Zet een eigen to-do bij een item, of haal hem eraf (itemId null). */
export async function setTodoItem(user: CurrentUser, todoId: string, itemId: string | null): Promise<{ item: { id: string; title: string } | null }> {
  await ownTodo(user, todoId);
  const item = itemId ? await itemForTodo(user, itemId) : null;
  await db.update(pages).set({ forItemId: item?.id ?? null, updatedAt: new Date(), updatedBy: user.id }).where(eq(pages.id, todoId));
  return { item };
}

/** Een nieuwe to-do bij een item, in je To Do of de eerste takenlijst van je Notities. Eerst het item controleren. */
export async function addTodoForItem(user: CurrentUser, itemId: string, title: string, day: string | null, extra: { priority?: PriorityName; repeat?: string | null } = {}) {
  const item = await itemForTodo(user, itemId);
  const row = await quickAddTask(user, title, day, undefined, extra.priority, extra.repeat);
  await db.update(pages).set({ forItemId: item.id }).where(eq(pages.id, row.id));
  return { ...row, item };
}

/** Bij welk item je eigen to-do's horen (alleen items die je mag zien), voor Notities & taken. */
export async function todoItemLinks(user: CurrentUser): Promise<Record<string, { id: string; title: string }>> {
  const p = await personalDatabases(user);
  const own = [p.notes, p.todo, p.calendar].filter((x): x is string => Boolean(x));
  if (!own.length) return {};
  const rows = await db
    .select({ id: pages.id, itemId: pages.forItemId })
    .from(pages)
    .where(and(inArray(pages.parentId, own), eq(pages.kind, "row"), isNull(pages.deletedAt), isNotNull(pages.forItemId)));
  const titles = await visibleItemTitles(user, rows.map((r) => r.itemId!));
  const out: Record<string, { id: string; title: string }> = {};
  for (const r of rows) if (r.itemId && titles.has(r.itemId)) out[r.id] = { id: r.itemId, title: titles.get(r.itemId)! };
  return out;
}

/**
 * Items waar je een to-do bij kunt zetten: zoeken op naam in borden en databases van het team die je mag zien (zonder
 * zoekterm: de items die aan jou zijn toegewezen). Met de naam van het bord erbij.
 */
export async function itemsForTodo(user: CurrentUser, query: string): Promise<{ id: string; title: string; board: string }[]> {
  const q = query.trim();
  const p = await personalDatabases(user);
  const own = new Set([p.notes, p.todo, p.calendar].filter((x): x is string => Boolean(x)));
  let candidates: { id: string }[];
  if (!q) {
    const { myTasks } = await import("./databases");
    candidates = (await myTasks(user, { onlyAssigned: true, personal: p })).filter((t) => t.kind === "item").slice(0, 30);
  } else {
    const { searchPages } = await import("./search");
    candidates = (await searchPages(user, q, 40, { snippets: false })).filter((h) => h.kind === "row");
  }
  if (!candidates.length) return [];
  const rows = await db
    .select({ id: pages.id, title: pages.title, parentId: pages.parentId })
    .from(pages)
    .where(and(inArray(pages.id, candidates.map((c) => c.id)), eq(pages.kind, "row"), isNull(pages.deletedAt)));
  const dbIds = [...new Set(rows.map((r) => r.parentId).filter((x): x is string => Boolean(x) && !own.has(x!)))];
  if (!dbIds.length) return [];
  const dbs = await db.select({ id: pages.id, title: pages.title, dbSchema: pages.dbSchema }).from(pages).where(and(inArray(pages.id, dbIds), isNull(pages.deletedAt)));
  // Alleen databases van het team: een bord, of iets met een status (geen notities van een collega).
  const team = new Map(
    dbs
      .filter((d) => {
        const parsed = dbSchemaSchema.safeParse(d.dbSchema);
        return parsed.success && (Boolean(parsed.data.board) || Boolean(firstOfType(parsed.data, "status")));
      })
      .map((d) => [d.id, d.title || "Naamloos"]),
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  return candidates.flatMap((c) => {
    const r = byId.get(c.id);
    const board = r?.parentId ? team.get(r.parentId) : undefined;
    return r && board ? [{ id: r.id, title: r.title || "Naamloos", board }] : [];
  });
}

/**
 * Haal je de datum weg bij een to-do zonder lijst, dan is hij geen to-do meer (noteIsTask) en verdwijnt hij uit Mijn
 * werk. Geeft daarom de lijst waar hij dan in moet: je eerste takenlijst. Null als dat niet speelt.
 */
export async function listForUndatedTodo(user: CurrentUser, id: string): Promise<string | null> {
  const { dbId, data } = await noteForChange(user, id);
  if (!data || (await roleOf(user, dbId, data)) !== "notes") return null;
  const listProp = noteListProperty(data.schema, notesViewOf(data.schema));
  const value = listProp && data.rows.find((r) => r.id === id)?.props[listProp.id];
  if (!listProp || listProp.options?.some((o) => o.id === value)) return null;
  return defaultTaskList(data.schema)?.id ?? null;
}

/** Notitie of taak bijwerken: afvinken, deadline, lijst, vastzetten, titel, prioriteit, herinnering, herhaling. */
export async function updateNote(
  user: CurrentUser,
  input: {
    id: string;
    title?: string;
    done?: boolean;
    deadline?: string | null;
    list?: string | null;
    pinned?: boolean;
    priority?: PriorityName;
    reminder?: string | null;
    repeat?: string | null;
    /** Labels op naam (#35): vervangt de labels; [] haalt ze allemaal weg. Nieuwe labels komen erbij. */
    labels?: string[];
  },
) {
  const { dbId, data } = await noteForChange(user, input.id);
  if (!data) return updateSharedItem(user, input.id, dbId, input);
  if (input.done === true) {
    const r = await completeOpenNote(user, input.id, data);
    // De status is al opgeslagen. Alleen de eventuele andere velden moeten nog mee.
    const { done: _d, ...rest } = input;
    if (Object.keys(rest).length > 1) await updateNote(user, rest);
    return r.next ? { ok: true, next: r.next } : { ok: true };
  }
  const role = await roleOf(user, dbId, data);
  if (role !== "notes") {
    // To Do, Kalender en taken en borden: status en datum. Op borden van het team komen geen velden van ons bij.
    const props: Props = {};
    const scoped = rowSchema(data, input.id);
    const status = firstOfType(scoped, "status");
    const date = statusDueProperty(scoped);
    if (input.done !== undefined && status) {
      const target = status.options?.find((o) => o.group === (input.done ? "done" : "todo"));
      if (target) props[status.id] = target.id;
    } else if (input.done !== undefined) {
      // Zonder status: het vinkje Klaar van de database zelf (als die er een heeft).
      const box = noteDoneProperty(scoped);
      if (box) props[box.id] = input.done;
    }
    if (input.deadline !== undefined && date) props[date.id] = deadlineValue(input.deadline);
    if (input.list !== undefined || input.pinned !== undefined || input.labels !== undefined) throw new AccessError("Deze taak staat niet in je Notities: een lijst, labels of vastzetten kan hier niet.");
    if (role === "team" && (input.priority !== undefined || input.repeat !== undefined))
      throw new AccessError("Dit is een taak van een bord of gedeeld bord: prioriteit en herhaling stel je daar in.");
    const schema = await ensureNoteFields(user, data, extraFields(input));
    Object.assign(props, extraProps(schema, input));
    if (input.repeat && input.deadline === undefined && date && !(data.rows.find((r) => r.id === input.id)?.props[date.id] as { start?: string } | null)?.start) props[date.id] = { start: localToday() };
    await updateRow(user, input.id, { ...(input.title !== undefined ? { title: input.title } : {}), props });
    if (input.reminder !== undefined) await setReminder(user, input.id, input.reminder);
    return { ok: true };
  }
  const taskFields = input.done !== undefined || input.deadline !== undefined;
  const labels = input.labels && labelNames(input.labels);
  const schema = await ensureNoteFields(user, data, [
    ...(taskFields ? TASK_FIELDS : []),
    ...(input.pinned !== undefined ? [{ name: PIN_PROPERTY_NAME, type: "checkbox" as const }] : []),
    ...extraFields(input),
    ...(labels ? [LABELS_FIELD] : []),
    ...(input.repeat && !taskFields ? TASK_FIELDS : []),
  ], labels);
  const props: Props = {};
  const due = noteDueProperty(schema);
  const done = noteDoneProperty(schema);
  const pin = notePinProperty(schema);
  if (input.deadline !== undefined && due) props[due.id] = deadlineValue(input.deadline);
  if (input.done !== undefined && done) props[done.id] = input.done;
  if (input.pinned !== undefined && pin) props[pin.id] = input.pinned;
  if (input.list !== undefined) {
    const listProp = noteListProperty(schema, notesViewOf(schema));
    if (!listProp) throw new AccessError("Dit bord heeft geen lijsten.");
    const name = input.list?.trim().toLowerCase();
    // Op id (Mijn werk, ook bij twee lijsten met dezelfde naam) of op naam (API en MCP).
    const opt = name && name !== "postvak in" ? listProp.options?.find((o) => o.id === input.list) ?? listProp.options?.find((o) => o.name.toLowerCase() === name) : undefined;
    if (name && name !== "postvak in" && !opt) throw new AccessError(`Lijst "${input.list}" bestaat niet.`);
    props[listProp.id] = opt?.id ?? null;
  }
  Object.assign(props, extraProps(schema, input));
  if (labels) Object.assign(props, labelProps(schema, labels));
  if (input.repeat && input.deadline === undefined && due) {
    const current = data.rows.find((r) => r.id === input.id);
    if (!(current?.props[due.id] as { start?: string } | null)?.start) props[due.id] = { start: localToday() };
  }
  await updateRow(user, input.id, { ...(input.title !== undefined ? { title: input.title } : {}), props });
  if (input.reminder !== undefined) await setReminder(user, input.id, input.reminder);
  return { ok: true };
}

/**
 * Afvinken, overal hetzelfde. In je Notities via het vinkje Klaar; in To Do, Kalender en taken en op borden via de
 * status (de eerste keuze uit de groep Klaar). Een herhalende taak blijft open: de deadline schuift door naar de
 * volgende keer (een herinnering schuift mee) en er komt een afgevinkt exemplaar bij voor de geschiedenis (zonder
 * inhoud en zonder herhaling). Geeft de nieuwe deadline terug, of null als de taak gewoon is afgevinkt.
 */
/**
 * Afvinken. doneOption (id of naam) kiest welke "klaar"-optie van de status het wordt, als er meer zijn (zoals Live en
 * Volledig afgerond), of een gesloten optie (zoals Geannuleerd); zonder keuze de eerste klaar-optie.
 */
export async function completeNote(user: CurrentUser, id: string, opts: { doneOption?: string } = {}): Promise<{ next: string | null; undo: CompleteUndo }> {
  const { dbId, data } = await noteForChange(user, id);
  if (!data) {
    await updateSharedItem(user, id, dbId, { done: true });
    return { next: null, undo: {} };
  }
  return completeOpenNote(user, id, data, opts);
}

async function completeOpenNote(user: CurrentUser, id: string, data: Awaited<ReturnType<typeof getDatabaseSelection>>, opts: { doneOption?: string } = {}) {
  const dbId = data.id;
  const useStatus = (await roleOf(user, dbId, data)) !== "notes";
  const row = data.rows.find((r) => r.id === id);
  if (!row) throw new AccessError(t("notities.taakWeg"));
  const scoped = rowSchema(data, id);
  const status = firstOfType(scoped, "status");
  const doneOptions = status?.options?.filter((o) => o.group === "done") ?? [];
  // Kiezen mag ook een gesloten status (zoals Geannuleerd): ook dan is het werk af en gaat het uit Mijn werk.
  const finishOptions = [...doneOptions, ...(status?.options?.filter((o) => o.group === "closed") ?? [])];
  const wanted = opts.doneOption?.trim().toLowerCase();
  const doneOption = wanted ? finishOptions.find((o) => o.id.toLowerCase() === wanted || o.name.trim().toLowerCase() === wanted) : doneOptions[0];
  if (wanted && useStatus && status && !doneOption) throw new AccessError(`"${opts.doneOption}" is geen status voor klaar of gesloten op dit bord. Kies uit: ${finishOptions.map((o) => o.name).join(", ") || "(geen)"}.`);
  // Een database van het team zonder status: het vinkje Klaar dat er al is (er komt niets bij).
  const teamBox = useStatus && !status ? noteDoneProperty(scoped) : null;
  if (useStatus && !teamBox && (!status || !doneOption)) throw new AccessError("Dit bord heeft geen status met Klaar.");
  const doneValue = (schema: DbSchema): Props => {
    if (teamBox) return { [teamBox.id]: true };
    if (useStatus) return { [status!.id]: doneOption!.id };
    const done = noteDoneProperty(schema);
    return done ? { [done.id]: true } : {};
  };
  const repProp = noteRepeatProperty(data.schema);
  const rule = repProp ? parseRepeat(row.props[repProp.id]) : null;
  const schema = useStatus ? data.schema : await ensureNoteFields(user, data, TASK_FIELDS);
  if (!rule) {
    const before = useStatus && status ? ((row.props[status.id] as string | null | undefined) ?? null) : undefined;
    await updateRow(user, id, { props: doneValue(schema) });
    return { next: null, undo: { status: before } };
  }
  const dueProp = useStatus ? statusDueProperty(scoped) : noteDueProperty(schema);
  if (!dueProp) throw new AccessError("Dit bord heeft geen datumkolom voor de deadline.");
  const oldDue = (row.props[dueProp.id] as { start?: string } | null)?.start ?? null;
  // Het ankerpunt (dag van de maand) onthouden, zodat de 31e na februari weer de 31e wordt.
  const anchored = anchoredRepeat(oldDue, rule, localToday());
  const next = nextDue(oldDue, anchored, localToday());
  // Herinneringen (van iedereen op deze taak) schuiven evenveel dagen mee als de deadline (R8).
  const shift = oldDue ? Math.round((Date.parse(`${dueDay(next)}T12:00:00Z`) - Date.parse(`${dueDay(oldDue)}T12:00:00Z`)) / 86_400_000) : 0;
  const oldRem = await reminderOf(user.id, id);
  // Het afgevinkte exemplaar: dezelfde velden, zonder herhaling (en zonder herinnering: die hoort bij de taak zelf).
  const copy: Props = { ...row.props, ...doneValue(schema), [repProp!.id]: null };
  // Stil: geen melding "toegewezen" en geen automatiseringen voor dit exemplaar (alleen geschiedenis).
  const created = await createRow(user, dbId, { title: row.title, props: copy }, undefined, { quiet: true });
  await updateRow(user, id, {
    props: {
      [dueProp.id]: { start: next },
      ...(anchored !== rule ? { [repProp!.id]: formatRepeat(anchored) } : {}),
    },
  });
  if (shift) await shiftReminders(id, shift);
  return { next, undo: { copyId: created.id, due: oldDue, reminder: oldRem, shift } };
}

/** Wat nodig is om afvinken terug te draaien (de knop in de melding "Taak voltooid"). */
export interface CompleteUndo {
  /** Gewone taak in een database met status: de status van vóór het afvinken. */
  status?: string | null;
  /** Herhalende taak: het afgevinkte exemplaar, en de deadline en herinnering van vóór het doorschuiven. */
  copyId?: string;
  due?: string | null;
  reminder?: string | null;
  /** Zoveel dagen schoven de herinneringen mee; terugdraaien schuift ze terug. */
  shift?: number;
}

/**
 * Afvinken terugdraaien. Gewoon: weer open (in een database met status de status van ervoor, anders de eerste uit
 * Te doen). Herhalend: het afgevinkte exemplaar naar de prullenbak en de oude deadline en herinnering terug.
 */
export async function undoCompleteNote(user: CurrentUser, id: string, undo: CompleteUndo) {
  const { dbId, data } = await noteForChange(user, id, undo.copyId);
  if (!data) return updateSharedItem(user, id, dbId, { done: false });
  if (undo.copyId) {
    // Herinneringen zijn van iedereen op de taak: meeschuiven kan alleen wie de taak mag bewerken, net als afvinken.
    if (undo.shift) await requirePageLevel(user, id, can.edit);
    // Alleen een afgevinkte rij uit dezelfde database mag weg.
    const useStatus = (await roleOf(user, dbId, data)) !== "notes";
    const schema = rowSchema(data, id);
    const copyRow = data.rows.find((r) => r.id === undo.copyId);
    const status = firstOfType(schema, "status");
    const box = noteDoneProperty(schema);
    const isDone =
      useStatus && status
        ? status.options?.find((o) => o.id === copyRow?.props[status.id])?.group === "done"
        : Boolean(box && copyRow?.props[box.id] === true);
    if (copyRow && isDone) await deleteRow(user, undo.copyId);
    const dueProp = useStatus ? statusDueProperty(schema) : noteDueProperty(schema);
    const props: Props = {};
    if (dueProp && undo.due !== undefined) props[dueProp.id] = deadlineValue(undo.due);
    if (Object.keys(props).length) await updateRow(user, id, { props });
    if (undo.shift) await shiftReminders(id, -undo.shift);
    return { ok: true };
  }
  if (undo.status) {
    const status = firstOfType(rowSchema(data, id), "status");
    if (status?.options?.some((o) => o.id === undo.status)) {
      await updateRow(user, id, { props: { [status.id]: undo.status } });
      return { ok: true };
    }
  }
  return updateNote(user, { id, done: false });
}

/**
 * Afgerond werk weer openzetten (FU-2): "Vandaag klaar" en "Afgelopen 14 dagen" in Mijn werk. De status van vóór het
 * afronden komt uit het activiteitenlog; staat die er niet (meer), dan de eerste status in de groep Te doen. Geeft de
 * status terug die het had, zodat terugdraaien precies die weer zet.
 */
export async function reopenTask(user: CurrentUser, id: string): Promise<{ was: string | null }> {
  const { data } = await noteForChange(user, id);
  const status = data && firstOfType(rowSchema(data, id), "status");
  const nu = status ? data.rows.find((r) => r.id === id)?.props[status.id] : null;
  const af = (v: unknown) => ["done", "closed"].includes(status?.options?.find((o) => o.id === v)?.group ?? "");
  if (!status || !af(nu)) {
    await undoCompleteNote(user, id, {});
    return { was: null };
  }
  const log = await db
    .select({ before: itemActivity.before })
    .from(itemActivity)
    .where(and(eq(itemActivity.rowId, id), eq(itemActivity.property, status.id), eq(itemActivity.kind, "updated")))
    .orderBy(desc(itemActivity.at))
    .limit(20);
  // Van Live naar Volledig afgerond telt niet: we zoeken de laatste status waarbij het nog open was.
  const vorige = log.map((l) => l.before).find((v) => typeof v === "string" && status.options?.some((o) => o.id === v) && !af(v));
  await undoCompleteNote(user, id, { status: (vorige as string | undefined) ?? null });
  return { was: nu as string };
}

/** Verzetten naar een andere dag (met behoud van de tijd), overal hetzelfde. */
export async function rescheduleNote(user: CurrentUser, id: string, day: string) {
  const { dbId, data } = await noteForChange(user, id);
  if (!data) return updateSharedItem(user, id, dbId, { deadline: day });
  const role = await roleOf(user, dbId, data);
  const schema = role === "notes" ? await ensureNoteFields(user, data, TASK_FIELDS) : data.schema;
  const due = role === "notes" ? noteDueProperty(schema) : statusDueProperty(rowSchema(data, id));
  if (!due) throw new AccessError("Dit bord heeft geen datumkolom.");
  const current = (data.rows.find((r) => r.id === id)?.props[due.id] as { start?: string } | null)?.start ?? "";
  await updateRow(user, id, { props: { [due.id]: { start: day + (current.length === 16 ? current.slice(10) : "") } } });
  return { ok: true };
}

/** Lijsten en mappen beheren, zoals in de zijbalk: maken, aanpassen (naam, type, kleur, map) en verwijderen. */
export async function manageNoteLists(
  user: CurrentUser,
  input: {
    action: "create_list" | "update_list" | "delete_list" | "create_folder" | "rename_folder" | "delete_folder" | "move_list" | "move_folder" | "create_label" | "update_label" | "delete_label";
    name: string;
    /** move_list en move_folder (1.51): vóór of na deze lijst of map (op naam). */
    before?: string;
    after?: string;
    newName?: string;
    type?: "note" | "task";
    color?: Color;
    folder?: string | null;
    view?: "list" | "board" | "calendar";
    /** delete_list bij een takenlijst: de lijst (op naam) waar de to-do's naartoe verhuizen, zoals in Mijn werk. */
    moveTo?: string;
    databaseId?: string;
  },
) {
  const databaseId = await notesDatabaseFor(user, input.databaseId);
  if (input.action === "create_label" || input.action === "update_label" || input.action === "delete_label") return manageLabel(user, databaseId, { ...input, action: input.action });
  const data = await getDatabaseInfo(user, databaseId);
  if (!data.canEditSchema) throw new AccessError("Je mag de lijsten van dit bord niet aanpassen.");
  const listProp = noteListProperty(data.schema, notesViewOf(data.schema));
  if (!listProp) throw new AccessError("Dit bord heeft geen keuzekolom voor lijsten.");
  const options = listProp.options ?? [];
  const folders = listProp.folders ?? [];
  const name = input.name.trim();
  const findOpt = () => {
    const o = options.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!o) throw new AccessError(`Lijst "${name}" bestaat niet.`);
    return o;
  };
  const findFolder = () => {
    const f = folders.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!f) throw new AccessError(`Map "${name}" bestaat niet.`);
    return f;
  };
  const folderId = (folder: string | null | undefined) => {
    if (folder === undefined) return undefined;
    if (folder === null || folder === "") return null;
    const f = folders.find((x) => x.name.toLowerCase() === folder.trim().toLowerCase());
    if (!f) throw new AccessError(`Map "${folder}" bestaat niet. Maak hem eerst met create_folder.`);
    return f.id;
  };
  let next: Property = listProp;
  switch (input.action) {
    case "create_list": {
      if (options.some((o) => o.name.toLowerCase() === name.toLowerCase())) throw new AccessError(`Lijst "${name}" bestaat al.`);
      const f = folderId(input.folder);
      next = { ...listProp, options: [...options, { id: newId("o"), name, color: input.color ?? "blue", kind: input.type ?? "note", ...(f ? { folder: f } : {}), ...(input.view ? { view: input.view } : {}) }] };
      break;
    }
    case "update_list": {
      const o = findOpt();
      const f = folderId(input.folder);
      next = {
        ...listProp,
        options: options.map((x) =>
          x.id === o.id
            ? {
                ...x,
                ...(input.newName ? { name: input.newName.trim() } : {}),
                ...(input.type ? { kind: input.type } : {}),
                ...(input.color ? { color: input.color } : {}),
                ...(input.view ? { view: input.view } : {}),
                ...(f !== undefined ? { folder: f ?? undefined } : {}),
              }
            : x,
        ),
      };
      break;
    }
    case "delete_list": {
      const o = findOpt();
      if (input.moveTo !== undefined) {
        const to = options.find((x) => x.name.toLowerCase() === input.moveTo!.trim().toLowerCase());
        if (!to) throw new AccessError(`Lijst "${input.moveTo}" bestaat niet.`);
        await (await import("./takenlijsten")).moveListRows(databaseId, listProp.id, o.id, to.id, user.id);
      }
      next = { ...listProp, options: options.filter((x) => x.id !== o.id) };
      break;
    }
    case "create_folder":
      if (folders.some((f) => f.name.toLowerCase() === name.toLowerCase())) throw new AccessError(`Map "${name}" bestaat al.`);
      next = { ...listProp, folders: [...folders, { id: newId("f"), name }] };
      break;
    case "rename_folder": {
      const f = findFolder();
      if (!input.newName?.trim()) throw new AccessError("Geef newName mee.");
      next = { ...listProp, folders: folders.map((x) => (x.id === f.id ? { ...x, name: input.newName!.trim() } : x)) };
      break;
    }
    case "delete_folder": {
      const f = findFolder();
      next = { ...listProp, folders: folders.filter((x) => x.id !== f.id), options: options.map((o) => (o.folder === f.id ? { ...o, folder: undefined } : o)) };
      break;
    }
    case "move_list": {
      const o = findOpt();
      const other = (n: string) => {
        const x = options.find((y) => y.name.toLowerCase() === n.trim().toLowerCase());
        if (!x || x.id === o.id) throw new AccessError(`Lijst "${n}" bestaat niet.`);
        return x.id;
      };
      const into = folderId(input.folder);
      const to: ListMove | null = input.before ? { before: other(input.before) } : input.after ? { after: other(input.after) } : into ? { intoFolder: into } : null;
      if (!to) throw new AccessError("Geef before, after of folder mee.");
      next = { ...listProp, options: moveListOption(options, o.id, to) };
      break;
    }
    case "move_folder": {
      const f = findFolder();
      const other = (n: string) => {
        const x = folders.find((y) => y.name.toLowerCase() === n.trim().toLowerCase());
        if (!x || x.id === f.id) throw new AccessError(`Map "${n}" bestaat niet.`);
        return x.id;
      };
      if (!input.before && !input.after) throw new AccessError("Geef before of after mee.");
      next = { ...listProp, folders: moveFolder(folders, f.id, input.before ? { before: other(input.before) } : { after: other(input.after!) }) };
      break;
    }
  }
  await saveSchema(user, databaseId, { ...data.schema, properties: data.schema.properties.map((p) => (p.id === listProp.id ? next : p)) }, data.schema);
  return { ok: true };
}

/** Labels (#35) maken, hernoemen, van kleur veranderen of weghalen. Weghalen haalt het label ook van de items. */
async function manageLabel(
  user: CurrentUser,
  databaseId: string,
  input: { action: "create_label" | "update_label" | "delete_label"; name: string; newName?: string; color?: Color },
) {
  const name = input.name.trim().replace(/^#/, "");
  const data = await getDatabaseInfo(user, databaseId);
  const prop = noteLabelsProperty(data.schema);
  if (input.action === "create_label") {
    const labels = labelNames([input.name]);
    if ((prop?.options ?? []).some(o => o.name.toLowerCase() === labels[0]?.toLowerCase())) throw new AccessError(`Label "${name}" bestaat al.`);
    await ensureNoteFields(user, data, [LABELS_FIELD], labels, input.color);
    return { ok: true };
  }
  if (!data.canEditSchema) throw new AccessError("Je mag de labels van dit bord niet aanpassen.");
  const label = prop?.options?.find((o) => o.name.toLowerCase() === name.toLowerCase());
  if (!prop || !label) throw new AccessError(`Label "${name}" bestaat niet.`);
  const newName = input.newName?.trim().replace(/^#/, "").slice(0, 40);
  if (newName && newName.toLowerCase() !== label.name.toLowerCase() && prop.options!.some((o) => o.name.toLowerCase() === newName.toLowerCase()))
    throw new AccessError(`Label "${newName}" bestaat al.`);
  const next: Property =
    input.action === "delete_label"
      ? { ...prop, options: prop.options!.filter((o) => o.id !== label.id) }
      : { ...prop, options: prop.options!.map((o) => (o.id === label.id ? { ...o, ...(newName ? { name: newName } : {}), ...(input.color ? { color: input.color } : {}) } : o)) };
  await saveSchema(user, databaseId, { ...data.schema, properties: data.schema.properties.map((p) => (p.id === prop.id ? next : p)) }, data.schema);
  return { ok: true };
}

/**
 * Een notitieblok voor op een pagina (bijvoorbeeld je werkplek): je eigen Notities met de TickTick-weergave. Heeft de
 * database die weergave nog niet, dan komt hij erbij (als je velden en weergaven mag aanpassen).
 */
export async function notesBlockFor(user: CurrentUser): Promise<{ databaseId: string; viewId: string }> {
  const databaseId = await notesDatabaseFor(user);
  const data = await getDatabaseInfo(user, databaseId);
  const own = data.schema.views.find((v) => v.type === "ticktick");
  if (own) return { databaseId, viewId: own.id };
  if (!data.canEditSchema || data.schema.views.length >= 20) return { databaseId, viewId: "" };
  const view: View = { ...notesViewOf(data.schema), id: newId("v"), name: "TickTick" };
  await saveSchema(user, databaseId, { ...data.schema, views: [...data.schema.views, view] }, data.schema);
  return { databaseId, viewId: view.id };
}
