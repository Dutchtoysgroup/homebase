/** Kladbestand: de "te verifiëren" punten. Elke test legt het GEWENSTE gedrag vast en staat op it.fails zolang de bug er is. */
import { describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { notifications, pages } from "@/db/schema";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase, myTasks, saveSchema } from "@/lib/databases";
import { saveRowAsTemplate } from "@/lib/row-templates";
import { completeNote } from "@/lib/notes";
import { newId } from "@/lib/db-model";

const stamp = Date.now();
async function person(name: string): Promise<CurrentUser> {
  const u = await upsertUserFromLogin({ entraOid: null, email: `ver-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
}

describe("sjablonen en tegelijk bewerken", () => {
  it.fails("een sjabloon bewaren gooit een veld dat iemand anders net toevoegde niet weg", async () => {
    const me = await person("sjabloon");
    const d = await createDatabase(me, { spaceId: (await ensurePrivateSpace(me)).id }, { title: "Sj", template: "leeg" });
    const row = await createRow(me, d.id, { title: "R" });
    let lost = 0;
    for (let i = 0; i < 5; i++) {
      const s0 = (await getDatabase(me, d.id)).schema;
      const field = { id: newId("p"), name: `Veld ${i}`, type: "text" as const };
      await Promise.all([saveRowAsTemplate(me, row.id, `Sjabloon ${i}`), saveSchema(me, d.id, { ...s0, properties: [...s0.properties, field] }, s0).catch(() => null)]);
      const after = (await getDatabase(me, d.id)).schema;
      if (!after.properties.some((p) => p.id === field.id) && after.templates?.some((t) => t.name === `Sjabloon ${i}`)) lost++;
    }
    expect(lost).toBe(0);
  });
});

describe("schema opslaan na een weergave verwijderen", () => {
  it.fails("de volgende wijziging (gebaseerd op wat de browser net opsloeg) is geen conflict met jezelf", async () => {
    const me = await person("weergave");
    const d = await createDatabase(me, { spaceId: (await ensurePrivateSpace(me)).id }, { title: "W", template: "leeg" });
    const s0 = (await getDatabase(me, d.id)).schema;
    const extra = { ...s0.views[0], id: newId("v"), name: "Tweede" };
    const s1 = await saveSchema(me, d.id, { ...s0, views: [...s0.views, extra] }, s0);
    // De browser verwijdert de tweede weergave en past direct daarna (vóór het antwoord) iets anders aan:
    // de basis van de tweede opslag is wat de browser zelf als nieuwe stand had.
    const optimistic = { ...s1, views: s1.views.filter((v) => v.id !== extra.id) };
    await saveSchema(me, d.id, optimistic, s1);
    const renamed = { ...optimistic, views: optimistic.views.map((v, i) => (i === 0 ? { ...v, name: "Hernoemd" } : v)) };
    await expect(saveSchema(me, d.id, renamed, optimistic)).resolves.toBeTruthy();
  });
});

describe("herhalende taak op een bord van het team", () => {
  it.fails("afvinken geeft de toegewezen collega geen nieuwe melding 'toegewezen' voor het afgevinkte exemplaar", async () => {
    const owner = await person("bord");
    const me = await person("afvinker");
    const team = await createDatabase(owner, { spaceId: (await ensurePrivateSpace(owner)).id }, { title: "Bord", template: "taken" });
    const s0 = (await getDatabase(owner, team.id)).schema;
    const s1 = await saveSchema(owner, team.id, { ...s0, properties: [...s0.properties, { id: newId("p"), name: "Herhalen", type: "text" }] }, s0);
    const wie = s1.properties.find((p) => p.type === "person")!;
    const datum = s1.properties.find((p) => p.type === "date")!;
    const herhalen = s1.properties.find((p) => p.name === "Herhalen")!;
    const job = await createRow(owner, team.id, { title: "Standup", props: { [wie.id]: [owner.id, me.id], [datum.id]: { start: "2026-12-02" }, [herhalen.id]: "FREQ=DAILY" } });
    await sharePage(owner, team.id, me.id, "edit");
    const count = async () => (await db.select().from(notifications).where(and(eq(notifications.userId, owner.id), eq(notifications.kind, "assigned")))).length;
    const before = await count();
    const r = await completeNote(me, job.id);
    expect(r.next).not.toBeNull();
    expect(await count()).toBe(before);
  });
});

describe("myTasks met veel notities", () => {
  it.fails("een taak blijft zichtbaar, ook met meer dan 3000 notities", async () => {
    const me = await person("veel");
    const { notesDatabaseFor, addNote } = await import("@/lib/notes");
    const notes = await notesDatabaseFor(me);
    const space = await ensurePrivateSpace(me);
    // 3100 gewone notities in één keer (geen taak: geen deadline, geen lijst).
    await db.execute(sql`INSERT INTO app_homebase.pages (space_id, parent_id, kind, title, props, created_by, updated_by, position)
      SELECT ${space.id}, ${notes}, 'row', 'Notitie ' || g, '{}'::jsonb, ${me.id}, ${me.id}, g FROM generate_series(1, 6000) g`);
    const tasks = [];
    for (let i = 0; i < 10; i++) tasks.push(await addNote(me, { title: `Taak ${i}`, deadline: "2026-12-03" }));
    const found = await myTasks(me);
    expect(tasks.filter((t) => !found.some((x) => x.id === t.id)).length).toBe(0);
    void pages;
  });
});
