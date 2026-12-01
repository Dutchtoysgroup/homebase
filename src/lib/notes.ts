import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { pages, users } from "@/db/schema";
import { AccessError, ensurePrivateSpace, getPageAccess, type CurrentUser } from "./access";
import { createDatabase, createRow, getDatabase, rowPreviews, saveSchema, updateRow } from "./databases";
import { writeContent } from "./api/content";
import { localParts } from "./automation-model";
import { addDays, dayKey, firstOfType, isNotesDatabase, newId, noteListProperty, notePinProperty, notesViewOf, PIN_PROPERTY_NAME, type Color, type DbSchema, type Property, type Props, type View } from "./db-model";
import {
  DONE_PROPERTY_NAME,
  DUE_PROPERTY_NAME,
  filterItems,
  listKind,
  noteDoneProperty,
  noteDueProperty,
  notePriorityProperty,
  noteReminderProperty,
  notesItems,
  priorityOptions,
  priorityValue,
  PRIORITY_NAMES,
  PRIORITY_PROPERTY_NAME,
  REMINDER_PROPERTY_NAME,
  REPEAT_PROPERTY_NAME,
  dueDay,
  formatRepeat,
  nextDue,
  noteRepeatProperty,
  parseRepeat,
  repeatLabel,
  type Priority,
  TODO_LIST,
  todoItems,
  type NoteItem,
  type SmartKey,
} from "./notes-model";

/**
 * Notities als eigen scherm (/notities), in de stijl van TickTick: snel en simpel. De notities zelf zijn gewoon rijen
 * in een database (standaard je eigen "Notities"), zodat tabel, bord, zoeken, delen, API en MCP blijven werken.
 */

/** De database waarin /notities werkt: een gekozen notitiedatabase, anders die van jezelf (gevonden of nieuw gemaakt). */
export async function notesDatabaseFor(user: CurrentUser, requested?: string | null, opts: { create?: boolean } = { create: true }): Promise<string> {
  if (requested) {
    const access = await getPageAccess(user, requested);
    if (access.page.kind !== "database" || access.page.deletedAt) throw new AccessError("Dit is geen database met notities.");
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
  if (!found && !opts.create) throw new AccessError("Je hebt nog geen database Notities. Open Notities in Homebase, of maak er een met create_database.");
  const id = found?.id ?? (await createDatabase(user, { spaceId: space.id }, { title: "Notities", template: "notities" })).id;
  await db.update(users).set({ notesPageId: id }).where(eq(users.id, user.id));
  return id;
}

/** Je persoonlijke To Do (voor het scherm Notities & taken), of null als die er niet (meer) is. */
export async function todoDatabaseFor(user: CurrentUser): Promise<string | null> {
  const me = await db.query.users.findFirst({ where: eq(users.id, user.id), columns: { todoPageId: true } });
  if (!me?.todoPageId) return null;
  return getPageAccess(user, me.todoPageId).then(
    (a) => (a.page.kind === "database" && !a.page.deletedAt ? me.todoPageId : null),
    () => null,
  );
}

const SMART_NAMES: Record<string, SmartKey> = {
  alles: "all", vandaag: "today", "volgende 7 dagen": "week", week: "week", "postvak in": "inbox", "zonder lijst": "inbox", vastgezet: "pinned", voltooid: "done",
};

/** Notities en taken voor de API en MCP, net als op het scherm: je notities plus (standaard) je persoonlijke To Do. */
export async function listNotes(user: CurrentUser, opts: { databaseId?: string; list?: string; query?: string; limit?: number } = {}) {
  const databaseId = await notesDatabaseFor(user, opts.databaseId, { create: false });
  const todoId = opts.databaseId ? null : await todoDatabaseFor(user);
  const [data, todo] = await Promise.all([getDatabase(user, databaseId), todoId ? getDatabase(user, todoId).catch(() => null) : null]);
  const view = notesViewOf(data.schema);
  const listProp = noteListProperty(data.schema, view);
  const options = listProp?.options ?? [];
  const folders = listProp?.folders ?? [];
  const items = [...notesItems(data.schema, view, data.rows), ...(todo ? todoItems(todo.schema, todo.rows) : [])];
  const today = dayKey(new Date());

  let key = "all";
  const wanted = opts.list?.trim().toLowerCase();
  if (wanted) {
    const opt = options.find((o) => o.name.toLowerCase() === wanted);
    const folder = folders.find((f) => f.name.toLowerCase() === wanted);
    if (opt) key = `list:${opt.id}`;
    else if (todo && wanted === (todo.title || "to do").toLowerCase()) key = TODO_LIST;
    else if (SMART_NAMES[wanted]) key = SMART_NAMES[wanted];
    else if (folder) key = `folder:${folder.id}`;
    else
      throw new AccessError(
        `Lijst "${opts.list}" bestaat niet. Kies uit: ${["Vandaag", "Volgende 7 dagen", "Postvak In", "Vastgezet", "Voltooid", ...(todo ? [todo.title] : []), ...options.map((o) => o.name), ...folders.map((f) => f.name)].join(", ")}.`,
      );
  }
  const previews = { ...(data.previews ?? (await rowPreviews(data.rows.map((r) => r.id)))), ...(todo ? await rowPreviews(todo.rows.map((r) => r.id)) : {}) };
  const q = opts.query?.trim().toLowerCase();
  const found = filterItems(items, key, today, (fid) => options.filter((o) => o.folder === fid).map((o) => o.id))
    .filter((i) => (q ? i.title.toLowerCase().includes(q) || (previews[i.id] ?? "").toLowerCase().includes(q) : true))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (a.due ?? "9999").localeCompare(b.due ?? "9999") || b.updatedAt.localeCompare(a.updatedAt));
  const listName = (i: NoteItem) => (i.source === "todo" ? todo?.title || "To Do" : (options.find((o) => o.id === i.listId)?.name ?? null));
  return {
    databaseId,
    todoDatabaseId: todo?.id ?? null,
    title: data.title,
    folders: folders.map((f) => ({ name: f.name, lists: options.filter((o) => o.folder === f.id).map((o) => o.name) })),
    lists: [
      ...(todo ? [{ name: todo.title || "To Do", type: "task" as const, color: null, folder: null, count: items.filter((i) => i.source === "todo" && !i.done).length }] : []),
      ...options.map((o) => ({
        name: o.name,
        type: listKind(o),
        color: o.color,
        folder: folders.find((f) => f.id === o.folder)?.name ?? null,
        count: items.filter((i) => i.listId === o.id && !(i.kind === "task" && i.done)).length,
      })),
    ],
    total: found.length,
    notes: found.slice(0, opts.limit ?? 100).map((i) => ({
      id: i.id,
      title: i.title || "Naamloos",
      type: i.kind,
      list: listName(i),
      deadline: i.due,
      done: i.kind === "task" ? i.done : undefined,
      priority: PRIORITY_NAMES[i.priority].toLowerCase(),
      reminder: i.reminder,
      repeat: i.repeat ? { rule: formatRepeat(i.repeat), label: repeatLabel(i.repeat, i.due) } : null,
      pinned: i.pinned,
      updatedAt: i.updatedAt,
      preview: previews[i.id] ?? "",
    })),
  };
}

/** Velden die pas nodig zijn als je ze gebruikt (zoals op het scherm): Vastgezet, Deadline, Klaar. */
type Wanted = { name: string; type: Property["type"]; options?: Property["options"] };
const PRIORITY_FIELD = (): Wanted => ({ name: PRIORITY_PROPERTY_NAME, type: "select", options: priorityOptions(() => newId("o")) });
const REMINDER_FIELD: Wanted = { name: REMINDER_PROPERTY_NAME, type: "date" };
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
async function ensureNoteFields(user: CurrentUser, databaseId: string, wanted: Wanted[]): Promise<DbSchema> {
  const data = await getDatabase(user, databaseId);
  const missing = wanted.filter((w) => !data.schema.properties.some((p) => p.type === w.type && p.name.trim().toLowerCase() === w.name.toLowerCase()));
  if (!missing.length) return data.schema;
  if (!data.canEditSchema) throw new AccessError("Je mag de velden van deze database niet aanpassen.");
  return saveSchema(user, databaseId, { ...data.schema, properties: [...data.schema.properties, ...missing.map((m) => ({ id: newId("p"), name: m.name, type: m.type, ...(m.options ? { options: m.options } : {}) }))] }, data.schema);
}
const TASK_FIELDS: Wanted[] = [
  { name: DUE_PROPERTY_NAME, type: "date" },
  { name: DONE_PROPERTY_NAME, type: "checkbox" },
];

const deadlineValue = (d: string | null | undefined) => (d ? { start: d } : null);
export type PriorityName = "hoog" | "middel" | "laag" | "geen";
const LEVEL: Record<PriorityName, Priority> = { hoog: 3, middel: 2, laag: 1, geen: 0 };

/** Prioriteit en herinnering zetten (de velden komen er zo nodig bij). Ook voor je To Do. */
async function extraProps(user: CurrentUser, dbId: string, input: { priority?: PriorityName; reminder?: string | null; repeat?: string | null }): Promise<Props> {
  const wanted = [
    ...(input.priority !== undefined ? [PRIORITY_FIELD()] : []),
    ...(input.reminder !== undefined ? [REMINDER_FIELD] : []),
    ...(input.repeat !== undefined ? [REPEAT_FIELD] : []),
  ];
  if (!wanted.length) return {};
  const schema = await ensureNoteFields(user, dbId, wanted);
  const props: Props = {};
  const prio = notePriorityProperty(schema);
  const rem = noteReminderProperty(schema);
  if (input.priority !== undefined && prio) props[prio.id] = priorityValue(prio, LEVEL[input.priority]);
  if (input.reminder !== undefined && rem) props[rem.id] = deadlineValue(input.reminder);
  const rp = noteRepeatProperty(schema);
  if (input.repeat !== undefined && rp) props[rp.id] = repeatText(input.repeat) ?? null;
  return props;
}

/** Notitie of taak maken, zoals snel toevoegen op het scherm (lijst op naam, of je To Do). */
export async function addNote(
  user: CurrentUser,
  input: { title: string; list?: string; deadline?: string | null; markdown?: string; pinned?: boolean; priority?: PriorityName; reminder?: string | null; repeat?: string | null; databaseId?: string },
) {
  // Een herhalende taak heeft een deadline nodig; zonder is dat vandaag.
  if (input.repeat && !input.deadline) input = { ...input, deadline: localToday() };
  const databaseId = await notesDatabaseFor(user, input.databaseId);
  const data = await getDatabase(user, databaseId);
  const listProp = noteListProperty(data.schema, notesViewOf(data.schema));
  const wanted = input.list?.trim().toLowerCase();
  let row: { id: string };
  const todoId = input.databaseId ? null : await todoDatabaseFor(user);
  const todo = todoId && wanted ? await getDatabase(user, todoId) : null;
  if (todo && wanted === (todo.title || "to do").toLowerCase()) {
    const date = firstOfType(todo.schema, "date");
    const extra = await extraProps(user, todo.id, input);
    row = await createRow(user, todo.id, { title: input.title, props: { ...(date && input.deadline ? { [date.id]: deadlineValue(input.deadline) } : {}), ...extra } });
  } else {
    const opt = wanted && wanted !== "postvak in" ? listProp?.options?.find((o) => o.name.toLowerCase() === wanted) : undefined;
    if (wanted && wanted !== "postvak in" && !opt) throw new AccessError(`Lijst "${input.list}" bestaat niet. Maak hem eerst met manage_note_lists.`);
    const needsTask = Boolean(input.deadline) || listKind(opt) === "task";
    const wantedFields = [...(needsTask ? TASK_FIELDS : []), ...(input.pinned ? [{ name: PIN_PROPERTY_NAME, type: "checkbox" as const }] : [])];
    const schema = wantedFields.length ? await ensureNoteFields(user, databaseId, wantedFields) : data.schema;
    const props: Props = {};
    if (opt && listProp) props[listProp.id] = opt.id;
    const due = noteDueProperty(schema);
    if (input.deadline && due) props[due.id] = deadlineValue(input.deadline);
    const pin = notePinProperty(schema);
    if (input.pinned && pin) props[pin.id] = true;
    Object.assign(props, await extraProps(user, databaseId, input));
    row = await createRow(user, databaseId, { title: input.title, props });
  }
  if (input.markdown) await writeContent(user, row.id, { markdown: input.markdown, mode: "replace" });
  return { id: row.id, url: `/notities?notitie=${row.id}` };
}

/** Notitie of taak bijwerken: afvinken, deadline, lijst, vastzetten, titel. Werkt ook voor je To Do. */
export async function updateNote(
  user: CurrentUser,
  input: { id: string; title?: string; done?: boolean; deadline?: string | null; list?: string | null; pinned?: boolean; priority?: PriorityName; reminder?: string | null; repeat?: string | null },
) {
  // Afvinken van een herhalende taak: de deadline schuift door (zie completeNote).
  if (input.done === true) {
    const r = await completeNote(user, input.id);
    if (r.next) {
      const { done: _d, ...rest } = input;
      if (Object.keys(rest).length > 1) await updateNote(user, rest);
      return { ok: true, next: r.next };
    }
  }
  const access = await getPageAccess(user, input.id);
  if (access.page.kind !== "row" || !access.page.parentId) throw new AccessError("Dit is geen notitie of taak.");
  const dbId = access.page.parentId;
  const todoId = await todoDatabaseFor(user);
  if (dbId === todoId) {
    const todo = await getDatabase(user, dbId);
    const props: Props = {};
    const status = firstOfType(todo.schema, "status");
    const date = firstOfType(todo.schema, "date");
    if (input.done !== undefined && status) {
      const target = status.options?.find((o) => o.group === (input.done ? "done" : "todo"));
      if (target) props[status.id] = target.id;
    }
    if (input.deadline !== undefined && date) props[date.id] = deadlineValue(input.deadline);
    if (input.list !== undefined || input.pinned !== undefined) throw new AccessError("Taken in je To Do hebben geen lijst of vastzetten.");
    Object.assign(props, await extraProps(user, dbId, input));
    if (input.repeat && input.deadline === undefined && date && !(todo.rows.find((r) => r.id === input.id)?.props[date.id] as { start?: string } | null)?.start) props[date.id] = { start: localToday() };
    await updateRow(user, input.id, { ...(input.title !== undefined ? { title: input.title } : {}), props });
    return { ok: true };
  }
  const wanted: { name: string; type: Property["type"] }[] = [
    ...(input.done !== undefined || input.deadline !== undefined ? TASK_FIELDS : []),
    ...(input.pinned !== undefined ? [{ name: PIN_PROPERTY_NAME, type: "checkbox" as const }] : []),
  ];
  const schema = wanted.length ? await ensureNoteFields(user, dbId, wanted) : (await getDatabase(user, dbId)).schema;
  const props: Props = {};
  const due = noteDueProperty(schema);
  const done = noteDoneProperty(schema);
  const pin = notePinProperty(schema);
  if (input.deadline !== undefined && due) props[due.id] = deadlineValue(input.deadline);
  if (input.done !== undefined && done) props[done.id] = input.done;
  if (input.pinned !== undefined && pin) props[pin.id] = input.pinned;
  if (input.list !== undefined) {
    const listProp = noteListProperty(schema, notesViewOf(schema));
    if (!listProp) throw new AccessError("Deze database heeft geen lijsten.");
    const name = input.list?.trim().toLowerCase();
    const opt = name && name !== "postvak in" ? listProp.options?.find((o) => o.name.toLowerCase() === name) : undefined;
    if (name && name !== "postvak in" && !opt) throw new AccessError(`Lijst "${input.list}" bestaat niet.`);
    props[listProp.id] = opt?.id ?? null;
  }
  Object.assign(props, await extraProps(user, dbId, input));
  if (input.repeat && input.deadline === undefined) {
    const s2 = await ensureNoteFields(user, dbId, TASK_FIELDS);
    const d2 = noteDueProperty(s2);
    const current = (await getDatabase(user, dbId)).rows.find((r) => r.id === input.id);
    if (d2 && !(current?.props[d2.id] as { start?: string } | null)?.start) props[d2.id] = { start: localToday() };
  }
  await updateRow(user, input.id, { ...(input.title !== undefined ? { title: input.title } : {}), props });
  return { ok: true };
}

/**
 * Afvinken. Een herhalende taak blijft open: de deadline schuift door naar de volgende keer (een herinnering schuift
 * mee), en er komt een afgevinkt exemplaar bij voor de geschiedenis (zonder inhoud en zonder herhaling). Werkt in je
 * notities en je To Do. Geeft de nieuwe deadline terug, of null als de taak gewoon is afgevinkt.
 */
export async function completeNote(user: CurrentUser, id: string): Promise<{ next: string | null }> {
  const access = await getPageAccess(user, id);
  if (access.page.kind !== "row" || !access.page.parentId) throw new AccessError("Dit is geen notitie of taak.");
  const dbId = access.page.parentId;
  const isTodo = dbId === (await todoDatabaseFor(user));
  const data = await getDatabase(user, dbId);
  const row = data.rows.find((r) => r.id === id);
  if (!row) throw new AccessError("Deze taak bestaat niet (meer).");
  const status = firstOfType(data.schema, "status");
  const doneValue = (schema: DbSchema): Props => {
    if (isTodo) {
      const target = status?.options?.find((o) => o.group === "done");
      return status && target ? { [status.id]: target.id } : {};
    }
    const done = noteDoneProperty(schema);
    return done ? { [done.id]: true } : {};
  };
  const repProp = noteRepeatProperty(data.schema);
  const rule = repProp ? parseRepeat(row.props[repProp.id]) : null;
  const schema = isTodo ? data.schema : await ensureNoteFields(user, dbId, TASK_FIELDS);
  if (!rule) {
    await updateRow(user, id, { props: doneValue(schema) });
    return { next: null };
  }
  const dueProp = isTodo ? data.schema.properties.find((p) => p.type === "date" && p.name.trim().toLowerCase() !== REMINDER_PROPERTY_NAME.toLowerCase()) : noteDueProperty(schema);
  if (!dueProp) throw new AccessError("Deze database heeft geen datumveld voor de deadline.");
  const oldDue = (row.props[dueProp.id] as { start?: string } | null)?.start ?? null;
  const next = nextDue(oldDue, rule, localToday());
  const remProp = noteReminderProperty(schema);
  const oldRem = remProp ? ((row.props[remProp.id] as { start?: string } | null)?.start ?? null) : null;
  let newRem: { start: string } | null = null;
  if (oldRem && oldDue) {
    const diff = Math.round((Date.parse(`${dueDay(next)}T12:00:00Z`) - Date.parse(`${dueDay(oldDue)}T12:00:00Z`)) / 86_400_000);
    newRem = { start: addDays(oldRem.slice(0, 10), diff) + oldRem.slice(10) };
  }
  // Het afgevinkte exemplaar: dezelfde velden, zonder herhaling en herinnering.
  const copy: Props = { ...row.props, ...doneValue(schema), [repProp!.id]: null, ...(remProp ? { [remProp.id]: null } : {}) };
  await createRow(user, dbId, { title: row.title, props: copy });
  await updateRow(user, id, { props: { [dueProp.id]: { start: next }, ...(remProp && oldRem ? { [remProp.id]: newRem } : {}) } });
  return { next };
}

/** Lijsten en mappen beheren, zoals in de zijbalk: maken, aanpassen (naam, type, kleur, map) en verwijderen. */
export async function manageNoteLists(
  user: CurrentUser,
  input: {
    action: "create_list" | "update_list" | "delete_list" | "create_folder" | "rename_folder" | "delete_folder";
    name: string;
    newName?: string;
    type?: "note" | "task";
    color?: Color;
    folder?: string | null;
    view?: "list" | "board" | "calendar";
    databaseId?: string;
  },
) {
  const databaseId = await notesDatabaseFor(user, input.databaseId);
  const data = await getDatabase(user, databaseId);
  if (!data.canEditSchema) throw new AccessError("Je mag de lijsten van deze database niet aanpassen.");
  const listProp = noteListProperty(data.schema, notesViewOf(data.schema));
  if (!listProp) throw new AccessError("Deze database heeft geen keuzeveld voor lijsten.");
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
  }
  await saveSchema(user, databaseId, { ...data.schema, properties: data.schema.properties.map((p) => (p.id === listProp.id ? next : p)) }, data.schema);
  return { ok: true };
}

/**
 * Een notitieblok voor op een pagina (bijvoorbeeld je werkplek): je eigen Notities met de TickTick-weergave. Heeft de
 * database die weergave nog niet, dan komt hij erbij (als je velden en weergaven mag aanpassen).
 */
export async function notesBlockFor(user: CurrentUser): Promise<{ databaseId: string; viewId: string }> {
  const databaseId = await notesDatabaseFor(user);
  const data = await getDatabase(user, databaseId);
  const own = data.schema.views.find((v) => v.type === "ticktick");
  if (own) return { databaseId, viewId: own.id };
  if (!data.canEditSchema || data.schema.views.length >= 20) return { databaseId, viewId: "" };
  const view: View = { ...notesViewOf(data.schema), id: newId("v"), name: "TickTick" };
  await saveSchema(user, databaseId, { ...data.schema, views: [...data.schema.views, view] }, data.schema);
  return { databaseId, viewId: view.id };
}
