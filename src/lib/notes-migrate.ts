import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { itemActivity, pages, users } from "@/db/schema";
import type { CurrentUser } from "./access";
import { dbSchemaSchema } from "./db-validation";
import { firstOfType, isFinishedGroup, newId, noteListProperty, notesViewOf, statusGroupOf, type DbSchema, type Option, type Property, type Props } from "./db-model";
import {
  DONE_PROPERTY_NAME,
  DUE_PROPERTY_NAME,
  PRIORITY_PROPERTY_NAME,
  REPEAT_PROPERTY_NAME,
  noteDoneProperty,
  noteDueProperty,
  notePriorityProperty,
  noteRepeatProperty,
  priorityOf,
  priorityOptions,
  priorityValue,
  statusDueProperty,
} from "./notes-model";

/**
 * V7: de To Do en Kalender en taken van vóór 1.28 worden gewone takenlijsten in je Notities. Daarna is er één plek
 * voor je eigen to-do's (scherm Notities & taken), net als bij nieuwe accounts.
 *
 * Er gaat niets verloren:
 * - elke rij blijft dezelfde pagina (zelfde id): inhoud, updates, herinneringen, koppelingen met items en deellinks
 *   blijven werken;
 * - datum, klaar, prioriteit en herhaling gaan naar de velden van Notities (Deadline, Klaar, Prioriteit, Herhalen);
 * - elk ander veld (zoals Lijst, Tags, Wie, Tekst, en de status zelf) komt er als eigen kolom bij, met dezelfde waarden;
 * - de lege database gaat naar de prullenbak (terug te zetten).
 *
 * Gebeurt één keer per gebruiker, vanzelf, als je Notities & taken opent (scherm of API).
 */

export interface MigrationPlan {
  schema: DbSchema;
  listOptionId: string;
  mapRow: (props: Props) => Props;
}

const lower = (s: string) => s.trim().toLowerCase();

/** Een naam die nog niet in gebruik is: "Lijst", anders "Lijst (To Do)", anders met een nummer erachter. */
function freeName(taken: string[], name: string, suffix: string): string {
  const used = new Set(taken.map(lower));
  if (!used.has(lower(name))) return name;
  const withSuffix = `${name} (${suffix})`;
  if (!used.has(lower(withSuffix))) return withSuffix;
  for (let i = 2; ; i++) if (!used.has(lower(`${withSuffix} ${i}`))) return `${withSuffix} ${i}`;
}

/** Hoe een oude database in de Notities past. Puur (zonder database), zodat het te testen is. */
export function planMigration(target: DbSchema, source: DbSchema, sourceTitle: string): MigrationPlan {
  const title = sourceTitle.trim() || "To Do";
  let schema: DbSchema = structuredClone(target);
  const ensure = (name: string, type: Property["type"], options?: Option[]): Property => {
    const found = schema.properties.find((p) => p.type === type && lower(p.name) === lower(name));
    if (found) return found;
    const p: Property = { id: newId("p"), name, type, ...(options ? { options } : {}) };
    schema = { ...schema, properties: [...schema.properties, p] };
    return p;
  };

  // De takenlijst zelf.
  const view = notesViewOf(schema);
  let listProp = noteListProperty(schema, view);
  if (!listProp) {
    listProp = { id: newId("p"), name: "Categorie", type: "select", options: [] };
    schema = { ...schema, properties: [...schema.properties, listProp] };
  }
  const listName = freeName((listProp.options ?? []).map((o) => o.name), title, "oud");
  const listOption: Option = { id: newId("o"), name: listName, color: "blue", kind: "task" };
  const lp = listProp.id;
  schema = { ...schema, properties: schema.properties.map((p) => (p.id === lp ? { ...p, options: [...(p.options ?? []), listOption] } : p)) };

  // Vaste velden.
  const status = firstOfType(source, "status");
  const date = statusDueProperty(source);
  const srcPrio = notePriorityProperty(source) ?? null;
  const srcRepeat = noteRepeatProperty(source) ?? null;
  const due = date ? ensure(DUE_PROPERTY_NAME, "date") : noteDueProperty(schema);
  const done = status ? ensure(DONE_PROPERTY_NAME, "checkbox") : noteDoneProperty(schema);
  const prio = srcPrio ? ensure(PRIORITY_PROPERTY_NAME, "select", priorityOptions(() => newId("o"))) : null;
  const repeat = srcRepeat ? ensure(REPEAT_PROPERTY_NAME, "text") : null;
  const mapped = new Set([date?.id, srcPrio?.id, srcRepeat?.id].filter(Boolean) as string[]);

  // De rest als eigen kolom, met dezelfde keuzes (en dus dezelfde optie-id's). De status wordt een keuzeveld.
  const extras = new Map<string, string>();
  for (const p of source.properties) {
    if (mapped.has(p.id)) continue;
    const name = freeName(schema.properties.map((x) => x.name), p.name, title);
    const copy: Property = { ...structuredClone(p), id: newId("p"), name };
    if (p.type === "status") {
      copy.type = "select";
      copy.options = (p.options ?? []).map(({ group: _group, ...o }) => o);
    }
    schema = { ...schema, properties: [...schema.properties, copy] };
    extras.set(p.id, copy.id);
  }

  const finalSchema = dbSchemaSchema.parse(schema);
  return {
    schema: finalSchema,
    listOptionId: listOption.id,
    mapRow: (props) => {
      const out: Props = { [lp]: listOption.id };
      if (date && due && props[date.id] != null) out[due.id] = props[date.id] as never;
      if (status && done) out[done.id] = isFinishedGroup(statusGroupOf(status, props[status.id] ?? null)) as never;
      if (srcPrio && prio) {
        const v = priorityValue(prio, priorityOf(srcPrio, props[srcPrio.id]));
        if (v) out[prio.id] = v as never;
      }
      if (srcRepeat && repeat && props[srcRepeat.id] != null) out[repeat.id] = props[srcRepeat.id] as never;
      for (const [from, to] of extras) if (props[from] != null) out[to] = props[from] as never;
      return out;
    },
  };
}

/**
 * Verhuist je oude To Do en Kalender en taken naar je Notities, als je die nog hebt. Geeft het aantal verhuisde
 * to-do's terug (0 als er niets te doen was). Veilig om vaak aan te roepen: de eerste keer doet het werk, daarna is
 * er niets meer.
 */
export async function migrateOldTaskLists(user: Pick<CurrentUser, "id">): Promise<number> {
  const me = await db.query.users.findFirst({ where: eq(users.id, user.id), columns: { notesPageId: true, todoPageId: true, calendarPageId: true } });
  if (!me?.notesPageId || (!me.todoPageId && !me.calendarPageId)) return 0;

  return db.transaction(async (tx) => {
    // Eén tegelijk per gebruiker, en opnieuw kijken binnen de transactie.
    const [row] = await tx.execute<{ notes_page_id: string | null; todo_page_id: string | null; calendar_page_id: string | null }>(
      sql`SELECT notes_page_id, todo_page_id, calendar_page_id FROM ${users} WHERE id = ${user.id} FOR UPDATE`,
    );
    if (!row?.notes_page_id) return 0;
    const sources = [row.todo_page_id, row.calendar_page_id].filter((x): x is string => Boolean(x));
    if (!sources.length) return 0;

    const ids = [row.notes_page_id, ...sources];
    const found = await tx
      .select({ id: pages.id, title: pages.title, dbSchema: pages.dbSchema, deletedAt: pages.deletedAt, kind: pages.kind, spaceId: pages.spaceId })
      .from(pages)
      .where(inArray(pages.id, ids));
    const notes = found.find((p) => p.id === row.notes_page_id);
    if (!notes || notes.kind !== "database" || notes.deletedAt) return 0;

    let target = dbSchemaSchema.parse(notes.dbSchema);
    let moved = 0;
    const now = new Date();
    for (const id of sources) {
      const src = found.find((p) => p.id === id);
      if (src && src.kind === "database" && !src.deletedAt) {
        const plan = planMigration(target, dbSchemaSchema.parse(src.dbSchema), src.title);
        target = plan.schema;
        const rows = await tx
          .select({ id: pages.id, props: pages.props })
          .from(pages)
          .where(and(eq(pages.parentId, id), eq(pages.kind, "row"), isNull(pages.deletedAt)));
        for (const r of rows) {
          await tx
            .update(pages)
            .set({ parentId: notes.id, spaceId: notes.spaceId, props: plan.mapRow((r.props ?? {}) as Props), updatedAt: now })
            .where(eq(pages.id, r.id));
        }
        if (rows.length) await tx.update(itemActivity).set({ databaseId: notes.id }).where(inArray(itemActivity.rowId, rows.map((r) => r.id)));
        // Blokken die de oude database tonen (zoals op de startpagina "Mijn werkplek"), tonen voortaan je Notities.
        await tx.execute(sql`
          UPDATE ${pages} SET content = replace(content::text, ${id}, ${notes.id})::jsonb
          WHERE space_id = ${src.spaceId} AND content IS NOT NULL AND content::text LIKE ${"%" + id + "%"}`);
        // De lege database naar de prullenbak: terug te zetten, en hij telt nergens meer mee.
        await tx.update(pages).set({ deletedAt: now, deletedBy: user.id }).where(eq(pages.id, id));
        moved += rows.length;
      }
    }
    await tx.update(pages).set({ dbSchema: target, updatedAt: now }).where(eq(pages.id, notes.id));
    await tx.update(users).set({ todoPageId: null, calendarPageId: null }).where(eq(users.id, user.id));
    return moved;
  });
}
