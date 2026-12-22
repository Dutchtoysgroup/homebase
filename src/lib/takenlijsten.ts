import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { pages } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { getDatabaseInfo, saveSchema } from "./databases";
import { COLORS, newId, noteListProperty, notesViewOf, type Color, type Option, type Property } from "./db-model";
import { listKind } from "./notes-model";
import { notesDatabaseFor } from "./notes";
import { t } from "./teksten";

/**
 * De takenlijsten van iemand, zoals je ze in Mijn werk kiest en beheert. Het zijn dezelfde lijsten als in Notities
 * (opties van het keuzeveld Lijst, met het type taken); hier alleen de lijsten waar to-do's in staan.
 */
export type TaskList = { id: string; name: string; color: Color };

const toList = (o: Option): TaskList => ({ id: o.id, name: o.name, color: o.color });

async function listsFor(user: CurrentUser, create: boolean) {
  const databaseId = await notesDatabaseFor(user, null, { create });
  const data = await getDatabaseInfo(user, databaseId);
  const prop = noteListProperty(data.schema, notesViewOf(data.schema));
  return { databaseId, data, prop: prop ?? null, options: prop?.options ?? [] };
}

/** Je takenlijsten, in de volgorde van je Notities. Zonder Notities: geen lijsten. */
export async function taskLists(user: CurrentUser): Promise<TaskList[]> {
  try {
    return (await listsFor(user, false)).options.filter((o) => listKind(o) === "task").map(toList);
  } catch (e) {
    if (e instanceof AccessError) return [];
    throw e;
  }
}

async function editable(user: CurrentUser) {
  const l = await listsFor(user, true);
  if (!l.data.canEditSchema || !l.prop) throw new AccessError(t("takenlijst.magNiet"));
  return { ...l, prop: l.prop };
}

const save = (user: CurrentUser, l: Awaited<ReturnType<typeof editable>>, options: Option[]) =>
  saveSchema(user, l.databaseId, { ...l.data.schema, properties: l.data.schema.properties.map((p): Property => (p.id === l.prop.id ? { ...l.prop, options } : p)) }, l.data.schema);

const tasksOf = (options: Option[]) => options.filter((o) => listKind(o) === "task").map(toList);

/** Een nieuwe takenlijst (zonder id), of de naam of kleur van een bestaande aanpassen. */
export async function saveTaskList(user: CurrentUser, input: { id?: string; name?: string; color?: Color }): Promise<{ id: string; lists: TaskList[] }> {
  const l = await editable(user);
  const name = input.name?.trim().slice(0, 100);
  if (input.name !== undefined && !name) throw new AccessError(t("takenlijst.naamLeeg"));
  if (name && l.options.some((o) => o.id !== input.id && o.name.trim().toLowerCase() === name.toLowerCase())) throw new AccessError(t("takenlijst.bestaatAl", { naam: name }));
  let options: Option[];
  let id = input.id;
  if (id) {
    if (!l.options.some((o) => o.id === id && listKind(o) === "task")) throw new AccessError(t("takenlijst.weg"));
    options = l.options.map((o) => (o.id === id ? { ...o, ...(name ? { name } : {}), ...(input.color ? { color: input.color } : {}) } : o));
  } else {
    if (!name) throw new AccessError(t("takenlijst.naamLeeg"));
    id = newId("o");
    // Een kleur die je nog niet gebruikt, zodat lijsten uit elkaar te houden zijn. Grijs is van "geen".
    const used = new Set(l.options.map((o) => o.color));
    const free = COLORS.filter((c) => c !== "gray");
    options = [...l.options, { id, name, color: input.color ?? free.find((c) => !used.has(c)) ?? free[l.options.length % free.length]!, kind: "task" }];
  }
  await save(user, l, options);
  return { id, lists: tasksOf(options) };
}

/**
 * Alle rijen van de ene naar de andere lijst. Alleen de waarde van het veld: verhuizen telt niet als bijwerken, want
 * `updated_at` bepaalt mede wanneer een to-do is afgerond.
 */
export async function moveListRows(databaseId: string, listProp: string, from: string, to: string, userId: string, only?: string[]): Promise<string[]> {
  if (from === to || only?.length === 0) return [];
  const moved = await db
    .update(pages)
    .set({ props: sql`jsonb_set(${pages.props}, ARRAY[${listProp}]::text[], to_jsonb(${to}::text))`, updatedBy: userId })
    .where(and(eq(pages.parentId, databaseId), eq(pages.kind, "row"), sql`${pages.props} ->> ${listProp} = ${from}`, only ? inArray(pages.id, only) : undefined))
    .returning({ id: pages.id });
  return moved.map((r) => r.id);
}

export type DeletedTaskList = { option: Option; index: number; to: string; rows: string[] };

/**
 * Een takenlijst verwijderen. De to-do's gaan mee naar je eerste andere takenlijst: zonder lijst en zonder datum zouden
 * ze een notitie worden en uit Mijn werk verdwijnen. Je laatste takenlijst blijft daarom altijd staan.
 */
export async function deleteTaskList(user: CurrentUser, listId: string): Promise<{ lists: TaskList[]; to: TaskList; undo: DeletedTaskList }> {
  const l = await editable(user);
  const index = l.options.findIndex((o) => o.id === listId && listKind(o) === "task");
  if (index < 0) throw new AccessError(t("takenlijst.weg"));
  const to = l.options.find((o) => o.id !== listId && listKind(o) === "task");
  if (!to) throw new AccessError(t("takenlijst.laatste"));
  const options = l.options.filter((o) => o.id !== listId);
  const rows = await moveListRows(l.databaseId, l.prop.id, listId, to.id, user.id);
  await save(user, l, options);
  return { lists: tasksOf(options), to: toList(to), undo: { option: l.options[index]!, index, to: to.id, rows } };
}

/** Verwijderen ongedaan maken: de lijst terug op zijn plek, met de to-do's die sindsdien niet verder verhuisden. */
export async function restoreTaskList(user: CurrentUser, undo: DeletedTaskList): Promise<{ lists: TaskList[] }> {
  const l = await editable(user);
  let options = l.options;
  if (!options.some((o) => o.id === undo.option.id)) {
    if (options.some((o) => o.name.trim().toLowerCase() === undo.option.name.trim().toLowerCase())) throw new AccessError(t("takenlijst.bestaatAl", { naam: undo.option.name }));
    options = [...options];
    options.splice(Math.min(Math.max(undo.index, 0), options.length), 0, { ...undo.option, kind: "task" });
    await save(user, l, options);
  }
  await moveListRows(l.databaseId, l.prop.id, undo.to, undo.option.id, user.id, undo.rows);
  return { lists: tasksOf(options) };
}

