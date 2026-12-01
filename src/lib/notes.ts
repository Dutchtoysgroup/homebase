import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { pages, users } from "@/db/schema";
import { AccessError, ensurePrivateSpace, getPageAccess, type CurrentUser } from "./access";
import { createDatabase, getDatabase, rowPreviews, saveSchema } from "./databases";
import { isNotesDatabase, newId, noteListProperty, notePinProperty, notesViewOf, type View } from "./db-model";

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

/** Voor de API en MCP: lijsten en notities (zonder inhoud; die lees je met get_page). */
export async function listNotes(user: CurrentUser, opts: { databaseId?: string; list?: string; query?: string; limit?: number } = {}) {
  const databaseId = await notesDatabaseFor(user, opts.databaseId, { create: false });
  const data = await getDatabase(user, databaseId);
  const listProp = noteListProperty(data.schema, notesViewOf(data.schema));
  const pinProp = notePinProperty(data.schema);
  const options = listProp?.options ?? [];
  const wanted = opts.list?.trim().toLowerCase();
  const listId = wanted ? options.find((o) => o.name.toLowerCase() === wanted)?.id : undefined;
  if (wanted && !listId && wanted !== "zonder lijst") throw new AccessError(`Lijst "${opts.list}" bestaat niet. Kies uit: ${options.map((o) => o.name).join(", ") || "(geen lijsten)"}.`);
  const previews = data.previews ?? (await rowPreviews(data.rows.map((r) => r.id)));
  const q = opts.query?.trim().toLowerCase();
  const notes = data.rows
    .map((r) => {
      const list = listProp ? (r.props[listProp.id] as string | null | undefined) : null;
      return {
        id: r.id,
        title: r.title || "Naamloos",
        list: options.find((o) => o.id === list)?.name ?? null,
        pinned: Boolean(pinProp && r.props[pinProp.id] === true),
        updatedAt: r.updatedAt,
        preview: previews[r.id] ?? "",
      };
    })
    .filter((n) => (wanted ? (wanted === "zonder lijst" ? n.list === null : n.list === options.find((o) => o.id === listId)?.name) : true))
    .filter((n) => (q ? n.title.toLowerCase().includes(q) || n.preview.toLowerCase().includes(q) : true))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
  return {
    databaseId,
    title: data.title,
    lists: options.map((o) => ({ name: o.name, color: o.color, count: data.rows.filter((r) => listProp && r.props[listProp.id] === o.id).length })),
    total: notes.length,
    notes: notes.slice(0, opts.limit ?? 100),
  };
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
