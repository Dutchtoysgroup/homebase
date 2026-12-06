import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { boardAutomations, pages } from "@/db/schema";
import { ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { readContent } from "@/lib/api/content";
import { getDatabase } from "@/lib/databases";
import { getForm, submitForm } from "@/lib/forms";
import { HUB_DEFS, HUB_TEMPLATES } from "@/lib/hub-templates";
import { createHub, hubTemplateList } from "@/lib/hubs";

/** Plan 4.9: hubsjablonen (pagina + borden + automatiseringen + formulier) en de galerij bij Nieuw bord. */

const stamp = Date.now();
let ann: CurrentUser;
let space: string;
beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `hub-ann-${stamp}@test.local`, name: "Ann" });
  ann = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  space = (await ensurePrivateSpace(ann)).id;
});

describe("hubsjablonen", () => {
  it.each(HUB_TEMPLATES)("%s: pagina met borden, recepten en formulier", async (id) => {
    const def = HUB_DEFS[id];
    const hub = await createHub(ann, { template: id, spaceId: space });
    expect(hub.skipped).toEqual([]);
    expect(hub.boards.map((b) => b.title)).toEqual(def.boards.map((b) => b.title));
    const [page] = await db.select().from(pages).where(eq(pages.id, hub.id));
    expect(page).toMatchObject({ title: def.name, icon: def.icon, kind: "page" });
    let autos = 0;
    for (const [i, b] of hub.boards.entries()) {
      const d = await getDatabase(ann, b.id);
      const bd = def.boards[i];
      const groups = d.schema.properties.find((p) => p.id === d.schema.board?.groupProperty)!.options!.map((o) => o.name);
      expect(groups).toEqual(bd.groups.map(([n]) => n));
      for (const c of bd.columns) expect(d.schema.properties.some((p) => p.name === c.name && p.type === c.type)).toBe(true);
      expect(d.schema.views.map((v) => v.type)).toEqual(["table", ...(bd.waterfall ? ["timeline"] : []), "board", "calendar", ...(bd.form ? ["form"] : [])]);
      if (bd.waterfall) {
        expect(d.schema.schedule?.workdays).toBe(true);
        const dep = d.schema.properties.find((p) => p.type === "relation" && p.dependsOn);
        expect(dep?.relation?.databaseId).toBe(b.id);
        expect(d.schema.properties.find((p) => p.id === d.schema.schedule?.milestoneProperty)?.type).toBe("checkbox");
      }
      const n = (await db.select().from(boardAutomations).where(eq(boardAutomations.pageId, b.id))).length;
      expect(n).toBe(bd.recipes.length);
      autos += n;
    }
    expect(hub.automations).toBe(autos);
    const content = await readContent(ann, hub.id, "blocks");
    const types = JSON.stringify(content.blocks);
    expect(types).toContain('"type":"work"');
    expect(types).toContain('"type":"chart"');
    for (const b of hub.boards) expect(types).toContain(b.id);
  });

  it("het formulier werkt: een inzending komt als item op het bord", async () => {
    const hub = await createHub(ann, { template: "contentplanning", spaceId: space });
    const board = hub.boards[0].id;
    const view = (await getDatabase(ann, board)).schema.views.find((v) => v.type === "form")!;
    const form = await getForm(ann, board, view.id);
    expect(form.title).toBe("Contentidee insturen");
    expect(form.questions[0]).toMatchObject({ property: "title", required: true });
    await submitForm(ann, board, view.id, { title: "Unboxing reel" });
    expect((await getDatabase(ann, board)).rows.some((r) => r.title === "Unboxing reel")).toBe(true);
  });

  it("alleen het bord (galerij bij Nieuw bord), met eigen naam", async () => {
    const r = await createHub(ann, { template: "influencers", spaceId: space, title: "Influencers zomer", only: "board" });
    const [page] = await db.select().from(pages).where(eq(pages.id, r.id));
    expect(page).toMatchObject({ kind: "database", title: "Influencers zomer", parentId: null });
    expect(r.automations).toBe(HUB_DEFS.influencers.boards[0].recipes.length);
  });

  it("de lijst voor de galerij en de API", () => {
    const list = hubTemplateList();
    expect(list.map((x) => x.id)).toEqual([...HUB_TEMPLATES]);
    expect(list[0].boards[0].columns.slice(0, 3)).toEqual(["Eigenaar", "Status", "Deadline"]);
  });
});
