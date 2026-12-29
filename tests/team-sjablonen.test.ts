import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { files, notifications, pages, spaceMembers, spaces } from "@/db/schema";
import { createPage, getSidebar, movePage, moveTargets, trashPage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { readContent, writeContent } from "@/lib/api/content";
import { TOOLS } from "@/lib/api/tools";
import { getBacklinks } from "@/lib/backlinks";
import { createDatabase } from "@/lib/databases";
import { duplicatePage } from "@/lib/duplicate";
import { searchPages } from "@/lib/search";
import { bewaarAlsTeamSjabloon, bewaarVoorstel, haalTeamSjabloonWeg, teamSjabloonOpPagina, teamSjablonen, teamSjabloonVoorbeeld, wijzigTeamSjabloon } from "@/lib/team-sjablonen";
import { filterBlokken, naamUitTitel, schoneBlokken, teamSjabloonTitel, teamSjabloonVan, voorgesteldeTeamSjablonen, zoekTeamSjablonen, type TeamSjabloon } from "@/lib/team-sjabloon-model";
import { t } from "@/lib/teksten";

/** Eigen pagina's als teamsjabloon (docs/ux-oplevering/teamsjablonen.md). */

const stamp = Date.now();
const mens = async (naam: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `ts-${naam.toLowerCase()}-${stamp}@test.local`, name: naam });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
const team = async (name: string, leden: [CurrentUser, "read" | "edit" | "full"][]) => {
  const [s] = await db.insert(spaces).values({ kind: "team", name }).returning();
  await db.insert(spaceMembers).values(leden.map(([u, level]) => ({ spaceId: s!.id, userId: u.id, level })));
  return s!.id;
};
const prive = async (u: CurrentUser) => (await db.query.spaces.findFirst({ where: and(eq(spaces.kind, "private"), eq(spaces.ownerId, u.id)) }))!.id;
const run = <T,>(u: CurrentUser, name: string, input: unknown) => {
  const tool = TOOLS.find((x) => x.name === name)!;
  return tool.run(u, tool.input.parse(input) as never) as Promise<T>;
};
const tekst = async (u: CurrentUser, id: string) => JSON.stringify((await readContent(u, id, "blocks")).blocks);

let maker: CurrentUser, collega: CurrentUser, lezer: CurrentUser, baas: CurrentUser, buiten: CurrentUser;
let ploeg: string, ander: string;
beforeAll(async () => {
  [maker, collega, lezer, baas, buiten] = (await Promise.all(["Fay", "Gijs", "Hedda", "Ilse", "Jip"].map(mens))) as [CurrentUser, CurrentUser, CurrentUser, CurrentUser, CurrentUser];
  ploeg = await team(`Ploeg ${stamp}`, [[maker, "edit"], [collega, "edit"], [lezer, "read"], [baas, "full"]]);
  ander = await team(`Ander ${stamp}`, [[maker, "edit"]]);
});

describe("model", () => {
  it("haalt de datum uit de naam, en alleen de datum", () => {
    expect(naamUitTitel("Weekstart 22 december")).toEqual({ naam: "Weekstart", datum: true });
    expect(naamUitTitel("Weekstart maandag 5 jan. 2027")).toEqual({ naam: "Weekstart", datum: true });
    expect(naamUitTitel("Notulen - 22-12-2026")).toEqual({ naam: "Notulen", datum: true });
    expect(naamUitTitel("2026-12-22 Overleg (team)")).toEqual({ naam: "Overleg (team)", datum: true });
    for (const naam of ["Top 5 decoraties", "Plan 2027", "Actie 3-2", "Stap 1 meivakantie", "Weekstart"]) expect(naamUitTitel(naam)).toEqual({ naam, datum: false });
  });

  it("de titel van een nieuwe pagina: met datum, of klaar om verder te typen", () => {
    const nu = new Date("2026-12-28T23:30:00Z");
    expect(teamSjabloonTitel({ naam: "Weekstart", datum: true }, nu)).toBe("Weekstart 29 december");
    expect(teamSjabloonTitel({ naam: "Briefing", datum: false }, nu)).toBe("Briefing ");
  });

  it("maakt blokken schoon, ook in een tabel en onder een inklapblok", () => {
    const persoon = { type: "mention", props: { kind: "person", targetId: "u1", label: "Gijs" } };
    const pagina = { type: "mention", props: { kind: "page", targetId: "p1", label: "Handleiding" } };
    const uit = JSON.stringify(schoneBlokken([
      { id: "a", type: "toggleListItem", props: {}, content: [], children: [{ id: "b", type: "checkListItem", props: { checked: true }, content: [persoon, pagina] }] },
      { id: "c", type: "table", props: {}, content: { type: "tableContent", rows: [{ cells: [{ type: "tableCell", content: [persoon] }] }] } },
    ]));
    expect(uit).not.toMatch(/"id":|"checked":true|"person"/);
    expect(uit.match(/@Gijs/g)).toHaveLength(2);
    expect(uit).toContain('"targetId":"p1"');
  });

  it("filtert blokken op elke diepte", () => {
    const blokken = [{ type: "paragraph", children: [{ type: "database", props: {} }, { type: "paragraph" }] }];
    expect(JSON.stringify(filterBlokken(blokken, (b) => b.type !== "database"))).not.toContain("database");
  });

  it("stelt voor wat bij de titel past, dan wat van dit team is", () => {
    const s = (id: string, naam: string, spaceId: string): TeamSjabloon => ({ id, naam, spaceId, icoon: null, kort: "voor maandag", datum: false, team: "Ploeg", maker: null, magAanpassen: true });
    const lijst = [s("1", "Weekstart", "a"), s("2", "Briefing", "b"), s("3", "Terugblik", "a")];
    expect(voorgesteldeTeamSjablonen(lijst, { spaceId: "a" }).map((x) => x.id)).toEqual(["1", "3"]);
    expect(voorgesteldeTeamSjablonen(lijst, { spaceId: "a", titel: "Brief" }).map((x) => x.id)).toEqual(["2", "1", "3"]);
    expect(zoekTeamSjablonen("maandag brief", lijst).map((x) => x.id)).toEqual(["2"]);
  });

  it("enkelvoud en meervoud", () => {
    expect(t("teamsjabloon.bordenBlijven", { n: 1 })).toMatch(/^1 bord gaat niet mee/);
    expect(t("teamsjabloon.bordenBlijven", { n: 2 })).toMatch(/^2 borden gaan niet mee/);
  });
});

describe("bewaren en gebruiken", () => {
  let bron: string, sjabloon: string, fileId: string;
  beforeAll(async () => {
    const p = await createPage(maker, { spaceId: await prive(maker), title: "Weekstart 22 december" });
    bron = p.id;
    const [f] = await db.insert(files).values({ pageId: bron, name: "foto.png", contentType: "image/png", size: 3, storageKey: `t/${stamp}`, uploadedBy: maker.id }).returning();
    fileId = f!.id;
    const eigenBord = await createDatabase(maker, { parentId: bron }, { title: "Los bord", template: "bord" });
    const teamBord = await createDatabase(maker, { spaceId: ploeg }, { title: "Teambord", template: "bord" });
    await writeContent(maker, bron, { mode: "replace", blocks: [
      { type: "heading", props: { level: 2 }, content: `Rondje zwaluwstaart${stamp}` },
      { type: "checkListItem", props: { checked: true }, content: "Agenda gedeeld" },
      { type: "paragraph", content: [{ type: "mention", props: { kind: "person", targetId: collega.id, label: "Gijs" } }] },
      { type: "image", props: { url: `/api/files/${fileId}`, name: "foto.png" } },
      { type: "database", props: { databaseId: eigenBord.id } },
      { type: "database", props: { databaseId: teamBord.id } },
    ] });
  });

  it("vult het venster alvast in", async () => {
    const v = await bewaarVoorstel(maker, bron);
    expect(v).toMatchObject({ naam: "Weekstart", datum: true, team: null });
    expect(v.teams.map((x) => [x.id, x.borden])).toEqual(expect.arrayContaining([[ploeg, 1], [ander, 2]]));
  });

  it("maakt een kopie in het team; het origineel blijft zoals het was", async () => {
    const voor = await tekst(maker, bron);
    const r = await bewaarAlsTeamSjabloon(maker, bron, { spaceId: ploeg, naam: " Weekstart ", kort: "Elke maandag", datum: true });
    sjabloon = r.id;
    expect(r).toMatchObject({ naam: "Weekstart", borden: 1 });
    expect(await tekst(maker, bron)).toBe(voor);
    const na = await tekst(collega, sjabloon);
    expect(na).toContain("@Gijs");
    expect(na).not.toContain(fileId);
    expect(na).not.toContain('"checked":true');
    expect(na.match(/"databaseId"/g)).toHaveLength(1);
    // De genoemde collega krijgt geen melding, ook niet als iemand het sjabloon gebruikt.
    const doel = await createPage(maker, { spaceId: ploeg });
    const g = await teamSjabloonOpPagina(maker, sjabloon, doel.id);
    await writeContent(maker, doel.id, { blocks: g.blokken, mode: "replace" });
    expect(await db.select().from(notifications).where(eq(notifications.userId, collega.id))).toHaveLength(0);
  });

  it("de afbeelding hoort bij de nieuwe pagina, dus ook wie alleen die pagina ziet, ziet hem", async () => {
    const doel = await createPage(collega, { spaceId: await prive(collega) });
    const { blokken } = await teamSjabloonOpPagina(collega, sjabloon, doel.id);
    const [f] = await db.select().from(files).where(eq(files.pageId, doel.id));
    expect(f!.storageKey).toBe(`t/${stamp}`);
    expect(JSON.stringify(blokken)).toContain(f!.id);
  });

  it("staat alleen in de galerij, niet in zijbalk, zoeken, verwijzingen of verplaatsen", async () => {
    expect((await teamSjablonen(collega)).map((x) => x.id)).toContain(sjabloon);
    expect((await teamSjablonen(collega)).find((x) => x.id === sjabloon)).toMatchObject({ naam: "Weekstart", kort: "Elke maandag", datum: true, maker: "Fay" });
    expect(JSON.stringify(await getSidebar(collega))).not.toContain(sjabloon);
    expect((await searchPages(collega, `zwaluwstaart${stamp}`)).map((x) => x.id)).not.toContain(sjabloon);
    const gewoon = await createPage(baas, { spaceId: ploeg, title: "Gewoon" });
    expect(JSON.stringify(await moveTargets(baas, gewoon.id))).not.toContain(sjabloon);
    const { blocks } = await readContent(collega, sjabloon, "blocks");
    await writeContent(collega, sjabloon, { mode: "replace", blocks: [...(blocks as unknown[]), { type: "paragraph", content: [{ type: "mention", props: { kind: "page", targetId: gewoon.id, label: "Gewoon" } }] }] });
    expect((await getBacklinks(collega, gewoon.id)).map((x) => x.id)).not.toContain(sjabloon);
  });

  it("rechten: lezen is gebruiken, bewerken is aanpassen, buiten het team bestaat het niet", async () => {
    expect((await teamSjablonen(lezer)).find((x) => x.id === sjabloon)).toMatchObject({ magAanpassen: false });
    expect((await teamSjablonen(collega)).find((x) => x.id === sjabloon)).toMatchObject({ magAanpassen: true });
    await teamSjabloonVoorbeeld(lezer, sjabloon);
    await expect(bewaarAlsTeamSjabloon(lezer, sjabloon, { spaceId: ploeg, naam: "X" })).rejects.toThrow();
    await expect(wijzigTeamSjabloon(lezer, sjabloon, { kort: "x" })).rejects.toThrow();
    await wijzigTeamSjabloon(collega, sjabloon, { kort: "Elke maandagochtend" });
    expect((await teamSjablonen(maker)).find((x) => x.id === sjabloon)).toMatchObject({ kort: "Elke maandagochtend", datum: true });
    expect(await teamSjablonen(buiten)).toEqual([]);
    await expect(teamSjabloonVoorbeeld(buiten, sjabloon)).rejects.toThrow();
    const eigen = await createPage(buiten, { spaceId: await prive(buiten) });
    await expect(teamSjabloonOpPagina(buiten, sjabloon, eigen.id)).rejects.toThrow();
    // En niemand vult een pagina waar hij niet mag schrijven.
    await expect(teamSjabloonOpPagina(lezer, sjabloon, (await createPage(maker, { spaceId: ploeg })).id)).rejects.toThrow();
  });

  it("bewaren mag alleen in een team waar je mag bewerken, niet dubbel, niet leeg en niet van een bord", async () => {
    const p = await createPage(lezer, { spaceId: await prive(lezer), title: "Van Hedda" });
    await writeContent(lezer, p.id, { markdown: "Tekst", mode: "replace" });
    await expect(bewaarAlsTeamSjabloon(lezer, p.id, { spaceId: ploeg, naam: "Van Hedda" })).rejects.toThrow(/geen pagina's maken/);
    await expect(bewaarAlsTeamSjabloon(maker, p.id, { spaceId: ploeg, naam: "Van Hedda" })).rejects.toThrow();
    await expect(bewaarAlsTeamSjabloon(maker, bron, { spaceId: ploeg, naam: "WEEKSTART" })).rejects.toThrow(/al een sjabloon/);
    await expect(bewaarAlsTeamSjabloon(maker, bron, { spaceId: ploeg, naam: "  " })).rejects.toThrow(/naam/);
    await expect(bewaarAlsTeamSjabloon(maker, bron, { spaceId: await prive(maker), naam: "X" })).rejects.toThrow(/team/);
    const leeg = await createPage(maker, { spaceId: ploeg });
    await expect(bewaarAlsTeamSjabloon(maker, leeg.id, { spaceId: ploeg, naam: "Leeg" })).rejects.toThrow(/leeg/);
  });

  it("niets raakt zoek: geen subpagina's of borden eronder, en niet naar een plek zonder galerij", async () => {
    await expect(createPage(baas, { parentId: sjabloon })).rejects.toThrow(/Onder een sjabloon/);
    await expect(createDatabase(baas, { parentId: sjabloon })).rejects.toThrow(/Onder een sjabloon/);
    const los = await createPage(baas, { spaceId: ploeg, title: "Los" });
    await expect(movePage(baas, los.id, { parentId: sjabloon })).rejects.toThrow(/Onder een sjabloon/);
    await expect(movePage(baas, sjabloon, { parentId: los.id })).rejects.toThrow(/ander team/);
    await expect(movePage(baas, sjabloon, { spaceId: await prive(baas) })).rejects.toThrow(/ander team/);
    const kopie = await duplicatePage(collega, sjabloon);
    const [p] = await db.select({ content: pages.content }).from(pages).where(eq(pages.id, kopie.id));
    expect(teamSjabloonVan(p!.content)).toBeNull();
  });

  it("weghalen mag de maker of wie volledige toegang heeft, en het komt weer terug", async () => {
    await expect(haalTeamSjabloonWeg(collega, sjabloon)).rejects.toThrow(/Alleen wie/);
    await expect(trashPage(maker, sjabloon)).rejects.toThrow();
    await haalTeamSjabloonWeg(maker, sjabloon);
    expect((await teamSjablonen(maker)).map((x) => x.id)).not.toContain(sjabloon);
    await expect(teamSjabloonVoorbeeld(maker, sjabloon)).rejects.toThrow(/bestaat niet/);
    await haalTeamSjabloonWeg(maker, sjabloon, true);
    expect((await teamSjablonen(maker)).map((x) => x.id)).toContain(sjabloon);
    await haalTeamSjabloonWeg(baas, sjabloon);
    await haalTeamSjabloonWeg(baas, sjabloon, true);
  });
});

describe("API", () => {
  it("bewaren, vinden, gebruiken en weghalen", async () => {
    const p = await run<{ id: string }>(maker, "create_page", { spaceId: ander, title: "Overdracht", icon: "🤝", markdown: "## Wat loopt er nog?" });
    const s = await run<{ teamTemplateId: string }>(maker, "save_page_template", { pageId: p.id, spaceId: ander, name: "Overdracht", description: "Bij vakantie", addDate: true });
    const lijst = await run<{ teamTemplateId?: string; name: string }[]>(maker, "list_page_templates", { query: "vakantie" });
    expect(lijst[0]).toMatchObject({ teamTemplateId: s.teamTemplateId, name: "Overdracht" });
    const nieuw = await run<{ id: string; title: string }>(maker, "create_page", { spaceId: ploeg, teamTemplateId: s.teamTemplateId });
    expect(nieuw.title).toMatch(/^Overdracht \d{1,2} \p{L}+$/u);
    expect(await tekst(collega, nieuw.id)).toContain("Wat loopt er nog?");
    await expect(run(maker, "create_page", { teamTemplateId: s.teamTemplateId, markdown: "x" })).rejects.toThrow(/markdown/);
    await run(maker, "update_page_template", { teamTemplateId: s.teamTemplateId, description: "Bij verlof" });
    await run(maker, "update_page_template", { teamTemplateId: s.teamTemplateId, deleted: true });
    expect(await run<unknown[]>(maker, "list_page_templates", { query: "verlof" })).toEqual([]);
  });
});
