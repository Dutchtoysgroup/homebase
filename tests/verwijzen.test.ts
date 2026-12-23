import { beforeAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { createPage, ensurePrivateSpace, sharePage, trashPage, unsharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createTeamSpace, setTeamMember } from "@/lib/admin";
import { taskChips } from "@/lib/action-items";
import { writeContent } from "@/lib/api/content";
import { runTool } from "@/lib/api/tools";
import { getBacklinks, metZinnen, verwijzingenTekst } from "@/lib/backlinks";
import { setBoardRule } from "@/lib/boards";
import { createDatabase, createRow, getDatabase } from "@/lib/databases";
import { notesDatabaseFor } from "@/lib/notes";
import { listNotifications } from "@/lib/notifications";
import { notificationText } from "@/lib/notification-text";
import { linkPages } from "@/lib/page-links";
import { maakVerwezenPagina, verwijsMenu, verwijzingKaart } from "@/lib/verwijzen";
import { bestaatAl, kortZin } from "@/lib/verwijzen-model";
import { FRAGMENT, zinMet } from "@/lib/yjs-text";

/** Slim verwijzen (Labs): het menu achter @ en [[, de kaart bij een verwijzing en "Hier genoemd" met de zin erbij. */
const stamp = Date.now();
let ik: CurrentUser, collega: CurrentUser, ruimte: string, bord: string, campagne: string, prive: string;

beforeAll(async () => {
  const mens = async (name: string): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `vw-${name}-${stamp}@test.local`, name: `${name} ${stamp}` });
    return { id: u.id, isAdmin: false, active: true, name: u.name, email: u.email };
  };
  [ik, collega] = await Promise.all([mens("Ik"), mens("Collega")]);
  ruimte = (await ensurePrivateSpace(ik)).id;
  campagne = (await createPage(ik, { spaceId: ruimte, title: `Campagne ${stamp}` })).id;
  prive = (await createPage(ik, { spaceId: ruimte, title: `Geheim ${stamp}` })).id;
  bord = (await createDatabase(ik, { spaceId: ruimte }, { title: `Bord ${stamp}`, template: "bord" })).id;
  await sharePage(ik, campagne, collega.id, "edit");
  await sharePage(ik, bord, collega.id, "edit");
});

describe("het menu", () => {
  it("toont zonder zoekwoord wat recent is, zonder de pagina zelf", async () => {
    const m = await verwijsMenu(ik, "", campagne);
    expect(m.recent.map((r) => r.id)).toContain(prive);
    expect(m.recent.map((r) => r.id)).not.toContain(campagne);
    expect(m.recent.map((r) => r.id)).not.toContain(await notesDatabaseFor(ik));
    expect(m.nieuw).toBeNull();
  });

  it("toont daaronder de rest van deze ruimte, zonder iets dubbel te noemen", async () => {
    const [team, los] = await Promise.all([createTeamSpace({ ...ik, isAdmin: true }, `Ruimte ${stamp}`), createPage(ik, { spaceId: ruimte, title: `Los ${stamp}` })]);
    await setTeamMember({ ...ik, isAdmin: true }, team.id, ik.id, "full");
    const hier = await Promise.all(Array.from({ length: 9 }, (_, i) => createPage(ik, { spaceId: team.id, title: `Team ${i} ${stamp}` })));
    const m = await verwijsMenu(ik, "", hier[0]!.id);
    expect(m.recent).toHaveLength(6);
    expect(m.ruimte.map((r) => r.id)).not.toContain(los.id);
    expect(m.ruimte.every((r) => r.spaceName === `Ruimte ${stamp}`)).toBe(true);
    const alles = [...m.recent, ...m.ruimte].map((r) => r.id);
    expect(new Set(alles).size).toBe(alles.length);
    expect(hier.slice(1).every((p) => alles.includes(p.id))).toBe(true);
    // Met een zoekwoord zijn beide kopjes leeg.
    expect(await verwijsMenu(ik, "Team", hier[0]!.id)).toMatchObject({ recent: [], ruimte: [] });
  });

  it("toont een collega alleen wat die mag openen, en biedt daar geen nieuwe pagina aan", async () => {
    const leeg = await verwijsMenu(collega, "", campagne);
    expect([...leeg.recent, ...leeg.ruimte].map((r) => r.id)).not.toContain(prive);
    const zoek = await verwijsMenu(collega, `Geheim ${stamp}`, campagne);
    expect(zoek.pages).toEqual([]);
    expect(zoek.nieuw).toBeNull();
    await expect(maakVerwezenPagina(collega, campagne, "Stiekem")).rejects.toThrow();
    await expect(verwijsMenu(collega, "", prive)).rejects.toThrow();
  });

  it("biedt een nieuwe pagina aan als de naam nog niet bestaat, en maakt hem in dezelfde ruimte", async () => {
    expect((await verwijsMenu(ik, `campagne ${stamp}`, prive)).nieuw).toBeNull();
    const naam = `Moodboard ${stamp}`;
    expect((await verwijsMenu(ik, naam, campagne)).nieuw).toEqual({ titel: naam, plek: "Privé" });
    const nieuw = await maakVerwezenPagina(ik, campagne, naam);
    expect(await verwijzingKaart(ik, nieuw.id)).toMatchObject({ soort: "pagina", titel: naam, plek: "Privé", door: ik.name });
    expect(await verwijzingKaart(collega, nieuw.id)).toBeNull();
  });
});

describe("de kaart", () => {
  it("toont status, eigenaar en deadline van een item, maar geen kolom die voor jou verborgen is", async () => {
    const { schema } = await getDatabase(ik, bord);
    const status = schema.properties.find((p) => p.type === "status")!;
    const persoon = schema.properties.find((p) => p.type === "person")!;
    const item = await createRow(ik, bord, { title: "Banner", props: { [status.id]: status.options![0]!.id, [persoon.id]: [collega.id] } });
    expect(await verwijzingKaart(collega, item.id)).toMatchObject({ soort: "item", titel: "Banner", plek: `Bord ${stamp}`, status: { name: status.options![0]!.name }, eigenaren: [collega.name] });
    await setBoardRule(ik, bord, { targetType: "column", targetId: status.id, viewers: [ik.id], editors: null });
    await setBoardRule(ik, bord, { targetType: "column", targetId: persoon.id, viewers: [ik.id], editors: null });
    expect(await verwijzingKaart(collega, item.id)).toMatchObject({ status: null, eigenaren: [] });
    expect((await taskChips(collega, [item.id]))[0]).toMatchObject({ status: null, owners: [] });
    expect((await taskChips(ik, [item.id]))[0]).toMatchObject({ status: { name: status.options![0]!.name }, owners: [collega.id] });
    // Ook als alleen het item gedeeld is, en niet het bord.
    await unsharePage(ik, bord, collega.id);
    await sharePage(ik, item.id, collega.id, "read");
    expect((await taskChips(collega, [item.id]))[0]).toMatchObject({ title: "Banner", status: null, owners: [] });
  });

  it("bestaat niet voor wat weg is of niet van jou", async () => {
    const weg = await createPage(ik, { spaceId: ruimte, title: "Weg" });
    await trashPage(ik, weg.id);
    expect(await verwijzingKaart(ik, weg.id)).toBeNull();
    expect(await verwijzingKaart(collega, prive)).toBeNull();
    expect(await verwijzingKaart(ik, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });
});

describe("hier genoemd", () => {
  it("geeft de zin erbij, alleen van pagina's die je mag openen, ook via de API", async () => {
    const doel = (await createPage(ik, { spaceId: ruimte, title: "Doel" })).id;
    await sharePage(ik, doel, collega.id, "read");
    // Alleen de verwijzing op een regel zegt niets nieuws; de regel met tekst erbij wel.
    await linkPages(ik, prive, doel);
    expect(await metZinnen(await getBacklinks(ik, doel), doel)).toMatchObject([{ id: prive, zin: null }]);
    await writeContent(ik, prive, { markdown: `Bespreek [Doel](/p/${doel}) met de baas`, mode: "append" });
    const links = await metZinnen(await getBacklinks(ik, doel), doel);
    expect(links).toMatchObject([{ id: prive, via: "tekst" }]);
    expect(links[0]!.zin).toBe("Bespreek Doel met de baas");
    expect(await runTool(ik, "get_backlinks", { pageId: doel })).toMatchObject({ links: [{ id: prive, zin: expect.stringContaining("Doel") }] });
    expect(await getBacklinks(collega, doel)).toEqual([]);
  });

  it("telt eerlijk door boven de dertig, en alleen wat je mag openen", async () => {
    const doel = (await createPage(ik, { spaceId: ruimte, title: "Veel genoemd" })).id;
    await sharePage(ik, doel, collega.id, "read");
    const bronnen = await Promise.all(Array.from({ length: 32 }, (_, i) => createPage(ik, { spaceId: ruimte, title: `Bron ${i}` })));
    for (const b of bronnen) await linkPages(ik, b.id, doel);
    const item = await createRow(ik, bord, { title: "Noemt het ook" });
    await linkPages(ik, item.id, doel);
    await sharePage(ik, bronnen[0]!.id, collega.id, "read");
    expect(verwijzingenTekst(await getBacklinks(ik, doel, Infinity))).toBe("Genoemd in 32 pagina's en 1 item");
    expect(verwijzingenTekst(await getBacklinks(collega, doel, Infinity))).toBe("Genoemd in 1 pagina");
  });

  it("leest boven de drie verwijzingen geen teksten", async () => {
    const veel = Array.from({ length: 4 }, (_, i) => ({ id: `${i}`, title: "x", icon: null, kind: "page", via: "tekst" as const }));
    expect(await metZinnen(veel, campagne)).toBe(veel);
  });

  it("pakt de regel zelf, niet de ingesprongen regels eronder", () => {
    const d = new Y.Doc();
    const blok = (stukken: (string | { id: string; label: string })[], onder: Y.XmlElement[] = []) => {
      const c = new Y.XmlElement("blockContainer");
      const p = new Y.XmlElement("paragraph");
      p.insert(0, stukken.map((x) => {
        if (typeof x === "string") return new Y.XmlText(x);
        const m = new Y.XmlElement("mention");
        m.setAttribute("kind", "page");
        m.setAttribute("targetId", x.id);
        m.setAttribute("label", x.label);
        return m;
      }));
      const kinderen: Y.XmlElement[] = [p];
      if (onder.length) {
        const g = new Y.XmlElement("blockGroup");
        g.insert(0, onder);
        kinderen.push(g);
      }
      c.insert(0, kinderen);
      return c;
    };
    const groep = new Y.XmlElement("blockGroup");
    groep.insert(0, [blok(["Kop"], [blok(["Zie ", { id: "a", label: "Plan" }, " voor vrijdag"], [blok(["Los ", { id: "b", label: "Ander" }])])])]);
    d.getXmlFragment(FRAGMENT).insert(0, [groep]);
    expect(zinMet(d, "a")).toBe("Zie Plan voor vrijdag");
    expect(zinMet(d, "b")).toBe("Los Ander");
    expect(zinMet(d, "c")).toBeNull();
  });

  it("kort een lange regel in rond de verwijzing", () => {
    const voor = "woord ".repeat(60);
    const zin = kortZin(`${voor}DOEL ${"staart ".repeat(60)}`, voor.length);
    expect(zin).toContain("DOEL");
    expect(zin.length).toBeLessThan(170);
    expect(zin).toMatch(/^… .* …$/);
    expect(kortZin("  kort   en goed ", 0)).toBe("kort en goed");
    expect(bestaatAl(" plan A", [{ title: "Plan a" }])).toBe(true);
  });
});

describe("@team in een pagina", () => {
  const noem = (teamId: string, label: string) => ({ type: "paragraph", content: [{ type: "text", text: "Kijken jullie even mee ", styles: {} }, { type: "mention", props: { kind: "team", targetId: teamId, label } }] });
  const voor = async (u: CurrentUser, pageId: string) => (await listNotifications(u, 50)).filter((n) => n.kind === "mention" && n.pageId === pageId);

  it("geeft het team een melding: wie de pagina kan openen, één keer, en alleen bij een team waar je in zit", async () => {
    const mens = async (naam: string): Promise<CurrentUser> => {
      const u = await upsertUserFromLogin({ entraOid: null, email: `vwt-${naam}-${stamp}@test.local`, name: `${naam} ${stamp}` });
      return { id: u.id, isAdmin: false, active: true, name: u.name, email: u.email };
    };
    const [lid, zonder] = await Promise.all([mens("Lid"), mens("Zonder")]);
    const beheer = { ...(await mens("Beheer")), isAdmin: true };
    const team = await createTeamSpace(beheer, `Team ${stamp}`);
    await Promise.all([ik, lid, zonder].map((u) => setTeamMember(beheer, team.id, u.id, "edit")));
    const vreemd = await createTeamSpace(beheer, `Vreemd ${stamp}`);
    await setTeamMember(beheer, vreemd.id, lid.id, "edit");
    const pagina = (await createPage(ik, { spaceId: ruimte, title: `Overleg ${stamp}` })).id;
    await sharePage(ik, pagina, lid.id, "edit");

    const menu = await verwijsMenu(ik, `Team ${stamp}`, pagina);
    expect(menu.teams).toEqual([{ id: team.id, name: `Team ${stamp}`, members: 1 }]);
    expect((await verwijsMenu(ik, "", pagina, { anyone: true })).teams).toEqual([]);

    await writeContent(ik, pagina, { mode: "append", blocks: [noem(vreemd.id, "Vreemd"), noem("geen-id", "Onzin")] });
    expect(await voor(lid, pagina)).toEqual([]);
    await writeContent(ik, pagina, { mode: "append", blocks: [noem(team.id, `Team ${stamp}`)] });
    const [melding, ...meer] = await voor(lid, pagina);
    expect(meer).toEqual([]);
    expect(melding!.details).toMatchObject({ team: `Team ${stamp}` });
    expect(notificationText(melding!).title).toContain(`@Team ${stamp}`);
    expect(await voor(zonder, pagina)).toEqual([]);
    expect(await voor(ik, pagina)).toEqual([]);
    // Verder schrijven op dezelfde pagina geeft niet nog een melding.
    await writeContent(ik, pagina, { mode: "append", markdown: "En nog iets." });
    expect(await voor(lid, pagina)).toHaveLength(1);
  });
});
