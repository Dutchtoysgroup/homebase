import { it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { upsertUserFromLogin, ensurePrivateSpace } from "@/lib/access";
import { createDatabase, createRow, getDatabase, saveSchema } from "@/lib/databases";
import { newBoardView } from "@/components/board/board-model";
import { localParts } from "@/lib/automation-model";
import { notesDatabaseFor } from "@/lib/notes";
import { writeContent } from "@/lib/api/content";
import { starterBlocks } from "@/lib/dashboard-model";
import { createDashboard } from "@/lib/dashboards";
import { newId, noteListProperty, notesViewOf, startSubitems, type DbSchema } from "@/lib/db-model";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// Snelheidstest (R14/R26): een bord met 1000 items en 300 subitems. Alleen voor de testdatabase; de vitest-setup wist
// die eerst. Draai via scripts/snelheid/run.sh.
const UIT = process.env.SNELHEID_DIR ?? path.join(os.tmpdir(), "homebase-snelheid");
mkdirSync(UIT, { recursive: true });

const log = (...a: unknown[]) => appendFileSync(path.join(UIT, "groot-bord.log"), a.join(" ") + "\n");
it("groot bord", async () => {
  const u = await upsertUserFromLogin({ entraOid: null, email: "test@homebase.local", name: "Test" });
  await db.update(users).set({ isAdmin: true, privacyAcceptedAt: new Date(), tourDoneAt: new Date() }).where(eq(users.id, u.id));
  const people = [u.id];
  for (const n of ["Anna", "Bram", "Chris", "Dewi", "Eva"]) {
    const x = await upsertUserFromLogin({ entraOid: null, email: `${n.toLowerCase()}@homebase.local`, name: `${n} Test` });
    await db.update(users).set({ privacyAcceptedAt: new Date(), tourDoneAt: new Date() }).where(eq(users.id, x.id));
    people.push(x.id);
  }
  const me = { id: u.id, isAdmin: true, active: true, name: u.name, email: u.email };
  const space = await ensurePrivateSpace(me);
  const board = (await createDatabase(me, { spaceId: space.id }, { title: "Groot bord", template: "bord" })).id;
  let d = await getDatabase(me, board);
  const kan = { id: newId("p"), name: "Kanalen", type: "multiSelect", options: ["Webshop NL", "Bol.com", "Amazon DE", "Instagram", "Nieuwsbrief"].map((n, i) => ({ id: `k${i}`, name: n, color: ["blue", "green", "orange", "pink", "purple"][i] })) };
  const loop = { id: newId("p"), name: "Looptijd", type: "date" };
  const bud = { id: newId("p"), name: "Oplage", type: "number", numberSummary: "sum" };
  const txt = { id: newId("p"), name: "Notitie", type: "text" };
  const url = { id: newId("p"), name: "Link", type: "url" };
  let schema = { ...d.schema, properties: [...d.schema.properties, kan, loop, bud, txt, url] } as DbSchema;
  const gp = schema.properties.find((p) => p.id === schema.board!.groupProperty)!;
  gp.options = ["Q1", "Q2", "Q3", "Q4", "Later"].map((n, i) => ({ id: `g${i}`, name: n, color: ["blue", "green", "orange", "purple", "gray"][i] })) as never;
  const sub = startSubitems(schema, board);
  schema = sub.schema;
  await saveSchema(me, board, schema);
  d = await getDatabase(me, board);
  schema = d.schema;
  const own = schema.properties.find((p) => p.type === "person")!;
  const status = schema.properties.find((p) => p.type === "status" && p.id !== gp.id)!;
  const due = schema.properties.find((p) => p.type === "date" && p.id !== loop.id);
  const t0 = Date.now();
  const ids: string[] = [];
  for (let i = 0; i < 1000; i++) {
    const day = String(1 + (i % 28)).padStart(2, "0");
    const props: Record<string, unknown> = {
      [gp.id]: `g${i % 5}`,
      [own.id]: [people[i % people.length]],
      [status.id]: status.options![i % status.options!.length].id,
      [kan.id]: [`k${i % 5}`, `k${(i + 2) % 5}`],
      [loop.id]: { start: `2027-0${1 + (i % 9)}-${day}`, end: `2027-0${1 + (i % 9)}-28` },
      [bud.id]: (i * 37) % 2000,
      [txt.id]: `Opmerking bij campagne ${i}, met wat langere tekst zoals in het echt`,
      [url.id]: `https://example.com/campagne/${i}`,
    };
    if (due) props[due.id] = { start: `2027-0${1 + (i % 9)}-${day}` };
    const r = await createRow(me, board, { title: `Campagne ${i + 1}`, props }, undefined, { quiet: true });
    ids.push(r.id);
  }
  for (let i = 0; i < 300; i++) {
    const parent = ids[i % 100];
    await createRow(me, board, { title: `Stap ${i + 1}`, props: { [sub.prop.id]: [parent], [gp.id]: `g${(i % 100) % 5}`, [own.id]: [people[i % people.length]] } }, undefined, { quiet: true });
  }
  const seedMs = Date.now() - t0;
  const times: number[] = [];
  for (let k = 0; k < 5; k++) {
    const s = performance.now();
    const x = await getDatabase(me, board, { lazyArchive: true });
    times.push(Math.round(performance.now() - s));
    if (k === 0) {
      log("rows", x.rows.length, "json KB", Math.round(JSON.stringify(x).length / 1024));
      for (const [key, v] of Object.entries(x)) log("  ", key, Math.round(JSON.stringify(v ?? null).length / 1024), "KB");
      for (const [key, v] of Object.entries(x.related ?? {})) log("   related", key === board ? "(zelf)" : key, (v as { rows: unknown[] }).rows.length, "rijen");
      log("  row voorbeeld", JSON.stringify(x.rows[5]));
    }
  }
  log("seed ms", seedMs, "getDatabase ms", times.join(", "));

  // Veel kleine groepen vallen elk onder de grens voor het vensteren van rijen.
  const spaceId = space.id;
  const teams = (await createDatabase(me, { spaceId }, { title: "Planning van de teams", template: "bord" })).id;
  const { schema: plan } = await getDatabase(me, teams);
  const group = plan.properties.find(p => p.id === plan.board!.groupProperty)!;
  group.options = Array.from({ length: 50 }, (_, i) => ({ id: `t${i}`, name: `Team ${i + 1}`, color: "blue" as const }));
  plan.views.push(newBoardView(plan, "board"), newBoardView(plan, "calendar"));
  await saveSchema(me, teams, plan);
  const state = plan.properties.find(p => p.type === "status")!;
  const date = plan.properties.find(p => p.type === "date")!;
  const person = plan.properties.find(p => p.type === "person")!;
  const month = localParts(new Date()).day.slice(0, 7);
  for (let i = 0; i < 1000; i++) {
    const props = {
      [group.id]: `t${Math.floor(i / 20)}`,
      [state.id]: state.options![i % state.options!.length].id,
      [date.id]: { start: `${month}-${String(1 + i % 28).padStart(2, "0")}` },
      [person.id]: [i % 3 === 0 ? me.id : people[1 + i % (people.length - 1)]],
    };
    await createRow(me, teams, { title: `Teamwerk ${i + 1}`, props }, undefined, { quiet: true });
  }

  // Vijf blokken delen dezelfde zes borden. Het aantal aanvragen hoort niet mee te vermenigvuldigen.
  const boardIds = [board, teams];
  for (let i = 1; i <= 4; i++) {
    const { id } = await createDatabase(me, { spaceId }, { title: `Project ${i}`, template: "bord" });
    await createRow(me, id, { title: `Projectitem ${i}`, props: {} }, undefined, { quiet: true });
    boardIds.push(id);
  }
  const { id: dashboard } = await createDashboard(me, { spaceId, title: "Teamoverzicht", boardIds });
  const blocks = [
    ...starterBlocks(boardIds, { intro: "Stand van zaken", calendar: "Deadlines" }),
    ...["battery", "workload", "deadlines"].map(kind => ({ type: "work", props: { kind, boards: JSON.stringify(boardIds) } })),
    { type: "chart", props: { kind: "bar", title: "Voortgang", databaseId: board, boards: JSON.stringify(boardIds.slice(1)) } },
  ];
  await writeContent(me, dashboard, { mode: "replace", blocks });
  // De editor opent na Enter in een notitielijst. Postvak In houdt de
  // cursor juist in de invoer. Vul de lijst die de test wil gebruiken.
  const notes = await notesDatabaseFor(me);
  const { schema: noteSchema } = await getDatabase(me, notes);
  const category = noteListProperty(noteSchema, notesViewOf(noteSchema));
  const noteList = category?.options?.find(o => o.kind !== "task")?.id;
  if (!category || !noteList) throw new Error("Notitielijst ontbreekt");
  for (let i = 1; i <= 250; i++) {
    await createRow(me, notes, { title: `Notitie ${i}`, props: { [category.id]: noteList } }, undefined, { quiet: true });
  }
  writeFileSync(path.join(UIT, "groot-bord.json"), JSON.stringify({ board, teams, dashboard, noteList }));
}, 600_000);
