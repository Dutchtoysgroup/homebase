import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { pages, users } from "@/db/schema";
import { createPage, ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { fillTemplate, readContent } from "@/lib/api/content";
import { setTemplate } from "@/lib/docs";

/**
 * Sjabloonpagina's (welkom, werkplek, tips, logboek, notulen, …) worden op de server gevuld, bij het aanmaken. Vroeger
 * gebeurde dat in de browser, en sloot iemand de pagina tussen claimen en opslaan, dan bleef hij voorgoed leeg.
 * Deze tests draaien zonder browser: wat hier inhoud heeft, heeft dat dus ook als niemand de pagina ooit opent.
 */

let liv: CurrentUser;
const stamp = Date.now();

type Content = { template?: string; type?: string; refs?: Record<string, string> } | null;
async function row(id: string) {
  const [r] = await db.select({ content: pages.content, searchText: pages.searchText }).from(pages).where(eq(pages.id, id));
  return { content: r.content as Content, text: r.searchText };
}
async function blocks(id: string) {
  return ((await readContent(liv, id, "blocks")) as { blocks: { type: string; children?: unknown[] }[] }).blocks;
}

beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `sjabloonpagina-${stamp}@test.local`, name: `Sam ${stamp}` });
  liv = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
});

describe("sjabloonpagina's worden op de server gevuld", () => {
  it("vult de werkplek, tips, logboek en welkomstpagina al bij de eerste login", async () => {
    const [me] = await db.select({ todo: users.todoPageId, notes: users.notesPageId }).from(users).where(eq(users.id, liv.id));
    const space = await ensurePrivateSpace(liv);
    const all = await db
      .select({ id: pages.id, title: pages.title })
      .from(pages)
      .where(and(eq(pages.spaceId, space.id), eq(pages.kind, "page")));
    const byTitle = (t: string) => all.find((p) => p.title === t)!.id;

    // Werkplek: tekst staat op de server, de markering is weg, de verwijzingen (refs) zijn bewaard.
    const home = await row(byTitle("Mijn werkplek"));
    expect(home.text).toContain("Je startpunt voor elke dag");
    expect(home.content?.template).toBeUndefined();
    // Sinds 1.28 geen losse To Do meer: de werkplek toont je Notities & taken als blok.
    expect(me.todo).toBeNull();
    expect(home.content?.refs?.notes).toBe(me.notes);
    const homeBlocks = await blocks(byTitle("Mijn werkplek"));
    expect(homeBlocks.map((b) => b.type)).toContain("columnList");
    expect(JSON.stringify(homeBlocks)).toContain(`"databaseId":"${me.notes}"`);
    expect(JSON.stringify(homeBlocks)).toContain(home.content!.refs!.notesView);

    for (const [title, text] of [
      ["Tips en tricks", "Dagelijks plannen"],
      ["Logboek", "Wat heb je vandaag gedaan?"],
      ["Welkom in je werkplek", "Dit is je eigen werkplek"],
    ]) {
      const r = await row(byTitle(title));
      expect(r.text, title).toContain(text);
      expect(r.content, title).toBeNull();
    }
  });

  it("vult een pagina uit een sjabloon direct bij aanmaken", async () => {
    const page = await createPage(liv, { spaceId: (await ensurePrivateSpace(liv)).id, title: "Overleg" });
    await setTemplate(liv, page.id, "notulen");
    const r = await row(page.id);
    expect(r.text).toContain("Actiepunten");
    expect(r.content).toBeNull();
    const read = (await readContent(liv, page.id)) as { markdown: string; templatePending: boolean };
    expect(read.templatePending).toBe(false);
    expect(read.markdown).toContain("Besluiten");
  });

  it("vult een oude, nog niet gevulde pagina alsnog bij lezen, en maar één keer", async () => {
    const page = await createPage(liv, { spaceId: (await ensurePrivateSpace(liv)).id, title: "Ideeën" });
    await db.update(pages).set({ content: { template: "idee" } }).where(eq(pages.id, page.id));

    const read = (await readContent(liv, page.id)) as { markdown: string; templatePending: boolean };
    expect(read.templatePending).toBe(false);
    expect(read.markdown).toContain("Het idee in één zin");

    // Opnieuw vullen doet niets meer: de markering is weg.
    expect(await fillTemplate(liv, page.id)).toBe(false);
    const again = (await readContent(liv, page.id)) as { markdown: string };
    expect(again.markdown.match(/Het idee in één zin/g)).toHaveLength(1);
  });

  it("laat bestaande tekst staan en haalt alleen de markering weg", async () => {
    const page = await createPage(liv, { spaceId: (await ensurePrivateSpace(liv)).id, title: "Al gevuld" });
    const { writeContent } = await import("@/lib/api/content");
    await writeContent(liv, page.id, { markdown: "Eigen tekst", mode: "replace" });
    await db.update(pages).set({ content: { template: "tips" } }).where(eq(pages.id, page.id));

    expect(await fillTemplate(liv, page.id)).toBe(true);
    const r = await row(page.id);
    expect(r.text).toContain("Eigen tekst");
    expect(r.text).not.toContain("Dagelijks plannen");
    expect(r.content).toBeNull();
  });
});
