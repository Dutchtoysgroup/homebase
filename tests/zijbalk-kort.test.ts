import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db";
import { pageVisits } from "@/db/schema";
import { createPage, ensurePrivateSpace, toggleFavorite, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { runTool } from "@/lib/api/tools";
import { setSharedSpaceMember } from "@/lib/spaces";
import { noteerBezoek, vasteTeams, zetTeamVast, zijbalkGebruik } from "@/lib/zijbalk-gebruik";
import { createSharedSpace } from "./team-maken";
import { ALLES_TOT, TOON, verdeelTeam, verdeelTeams } from "@/lib/zijbalk-kort";

const r = (id: string, parentId: string | null = null) => ({ id, parentId });
const boom = (n: number) => Array.from({ length: n }, (_, i) => r(`p${i + 1}`));
const ids = (l: { id: string }[]) => l.map((i) => i.id);
const niets = { favorieten: [], bezocht: [], open: [] };

describe("een groot team kort houden", () => {
  it("een klein team staat er helemaal, met je favorieten bovenaan", () => {
    const v = verdeelTeam(boom(ALLES_TOT), { ...niets, favorieten: ["p5"], bezocht: ["p8"] });
    expect(ids(v.boven)).toEqual(["p5", "p1", "p2", "p3", "p4", "p6", "p7", "p8"]);
    expect(v).toMatchObject({ rest: [], aantal: 0 });
  });

  it("een groot team: favorieten in jouw volgorde, dan wat je opende in de volgorde van het team", () => {
    const v = verdeelTeam(boom(20), { ...niets, favorieten: ["p9", "p2"], bezocht: ["p20", "p11", "p2", "p15"] });
    expect(ids(v.boven)).toEqual(["p9", "p2", "p1", "p3", "p11", "p15", "p20"]);
    expect(v.boven).toHaveLength(TOON);
    expect(v.aantal).toBe(13);
    expect(new Set([...ids(v.boven), ...ids(v.rest)]).size).toBe(20);
  });

  it("wat je opent komt erbij; er verdwijnt niets", () => {
    const eerst = verdeelTeam(boom(20), niets);
    const daarna = verdeelTeam(boom(20), { ...niets, open: [...ids(eerst.boven), "p19"] });
    expect(ids(daarna.boven)).toEqual([...ids(eerst.boven), "p19"]);
    const metFavoriet = verdeelTeam(boom(20), { ...niets, favorieten: ["p18"], open: [...ids(eerst.boven), "p19"] });
    expect(ids(metFavoriet.boven)).toEqual(["p18", ...ids(eerst.boven), "p19"]);
  });

  it("favorieten vallen nooit weg, ook niet als het er veel zijn", () => {
    const favorieten = ids(boom(12));
    expect(ids(verdeelTeam(boom(20), { ...niets, favorieten }).boven)).toEqual(favorieten);
  });

  it("nooit \"Nog 1\"", () => {
    const v = verdeelTeam(boom(9), { ...niets, open: ["p9"] });
    expect(v.aantal).toBe(0);
    expect(v.boven).toHaveLength(9);
  });

  it("een subpagina telt voor de regel waar hij onder hangt en gaat mee", () => {
    const v = verdeelTeam([...boom(20), r("sub", "p17"), r("diep", "sub")], { ...niets, bezocht: ["diep"] });
    expect(ids(v.boven)).toEqual(expect.arrayContaining(["p17", "sub", "diep"]));
  });

  it("een favoriet onder een andere pagina staat bovenaan, en maar één keer", () => {
    const v = verdeelTeam([...boom(20), r("sub", "p17"), r("diep", "sub")], { ...niets, favorieten: ["sub"] });
    expect(v.boven[0]).toMatchObject({ id: "sub", parentId: null });
    expect(ids(v.boven)).toContain("diep");
    expect(ids(v.rest)).toContain("p17");
    expect([...v.boven, ...v.rest].filter((i) => i.id === "sub")).toHaveLength(1);
  });

  it("kan tegen een kring in de boom", () => {
    expect(() => verdeelTeam([r("a", "b"), r("b", "a"), ...boom(10)], niets)).not.toThrow();
  });
});

describe("teams vastzetten", () => {
  const teams = boom(6);
  it("zonder vastgezet team staan ze er allemaal", () => {
    expect(verdeelTeams(teams, [], [])).toEqual({ boven: teams, rest: [] });
    expect(verdeelTeams(teams, ["weg"], []).boven).toHaveLength(6);
  });
  it("vastgezet eerst, waar je bent blijft staan, de rest erachter", () => {
    const v = verdeelTeams(teams, ["p4", "p1"], ["p6"]);
    expect(ids(v.boven)).toEqual(["p4", "p1", "p6"]);
    expect(ids(v.rest)).toEqual(["p2", "p3", "p5"]);
  });
  it("nooit \"Nog 1 teams\"", () => {
    expect(verdeelTeams(boom(3), ["p1", "p2"], [])).toMatchObject({ rest: [] });
  });
});

describe("wat Homebase onthoudt", () => {
  let fay: CurrentUser, bob: CurrentUser, team: string, pagina: string;
  beforeAll(async () => {
    const n = randomUUID().slice(0, 8);
    const cu = async (name: string): Promise<CurrentUser> => {
      const u = await upsertUserFromLogin({ entraOid: null, email: `${name.toLowerCase()}-${n}@test.local`, name });
      return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    };
    fay = await cu("Fay");
    bob = await cu("Bob");
    team = (await createSharedSpace(fay, `Team ${n}`)).id;
    pagina = (await createPage(fay, { spaceId: team, title: "Plan" })).id;
  });
  it("vastzetten kan alleen in een team waar je lid van bent, en is van jou alleen", async () => {
    await expect(zetTeamVast(bob, team, true)).rejects.toThrow("geen lid");
    await setSharedSpaceMember(fay, team, bob.id, "edit");
    await zetTeamVast(bob, team, true);
    await zetTeamVast(bob, team, true);
    expect(await vasteTeams(bob.id)).toEqual([team]);
    expect(await vasteTeams(fay.id)).toEqual([]);
    await zetTeamVast(bob, team, false);
    expect(await vasteTeams(bob.id)).toEqual([]);
  });

  it("iets van een collega is nieuw tot je het opent", async () => {
    // De eerste keer is niets nieuw: Homebase weet nog niet wat je al kende.
    expect((await zijbalkGebruik(bob.id, [team])).nieuw).toEqual([]);
    await noteerBezoek(bob, (await createPage(bob, { spaceId: (await ensurePrivateSpace(bob)).id, title: "Van mij" })).id);
    await db.update(pageVisits).set({ visitedAt: sql`now() - interval '3 days'` }).where(eq(pageVisits.userId, bob.id));
    expect((await zijbalkGebruik(bob.id, [team])).nieuw).toEqual([pagina]);
    expect((await zijbalkGebruik(fay.id, [team])).nieuw).toEqual([]);
    await noteerBezoek(bob, pagina);
    expect(await zijbalkGebruik(bob.id, [team])).toMatchObject({ nieuw: [], bezocht: [pagina, expect.any(String)] });
    expect((await zijbalkGebruik(fay.id, [team])).bezocht).toEqual([]);
  });

  it("houdt één regel per pagina bij en schrijft niet bij elke klik", async () => {
    const waar = and(eq(pageVisits.userId, bob.id), eq(pageVisits.pageId, pagina));
    const lees = async () => (await db.select().from(pageVisits).where(waar)).map((x) => x.visitedAt.getTime());
    const [eerst] = await lees();
    await noteerBezoek(bob, pagina);
    expect(await lees()).toEqual([eerst]);
    await db.update(pageVisits).set({ visitedAt: sql`now() - interval '2 days'` }).where(waar);
    await noteerBezoek(bob, pagina);
    const later = await lees();
    expect(later).toHaveLength(1);
    expect(later[0]).toBeGreaterThanOrEqual(eerst);
  });

  it("zonder toegang wordt er niets onthouden", async () => {
    const geheim = await createPage(fay, { spaceId: (await ensurePrivateSpace(fay)).id, title: "Privé" });
    await expect(noteerBezoek(bob, geheim.id)).rejects.toThrow();
    expect((await zijbalkGebruik(bob.id, [team])).bezocht).not.toContain(geheim.id);
  });

  it("pin_team doet hetzelfde via de API, en get_overview laat het zien", async () => {
    await toggleFavorite(bob, pagina);
    await runTool(bob, "pin_team", { team, pinned: true });
    const overzicht = (await runTool(bob, "get_overview", {})) as { spaces: { id: string; pinned: boolean }[]; favorites: { id: string }[] };
    expect(overzicht.spaces.find((s) => s.id === team)?.pinned).toBe(true);
    expect(overzicht.favorites.map((f) => f.id)).toContain(pagina);
    await expect(runTool(bob, "pin_team", { team: "Bestaat niet", pinned: true })).rejects.toThrow("Geen team");
  });
});
