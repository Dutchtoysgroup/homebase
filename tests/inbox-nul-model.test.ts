import { describe, expect, it } from "vitest";
import {
  groepeer,
  deadlineTekst,
  herinneringTekst,
  laterFout,
  laterKeuzes,
  samenvatting,
  sorteer,
  stap,
  terugReden,
  volgendeNa,
  voegToe,
  wieTekst,
  type InboxMelding,
} from "@/lib/inbox-nul-model";

/** Inbox naar nul: het pure model (groeperen, volgorde, later, navigeren). */

const IK = "11111111-1111-4111-8111-111111111111";
const KIM = "22222222-2222-4222-8222-222222222222";
const JOOST = "33333333-3333-4333-8333-333333333333";
const P1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const P2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const BORD = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

let teller = 0;
const m = (over: Partial<InboxMelding>): InboxMelding => ({
  id: `00000000-0000-4000-8000-${String(++teller).padStart(12, "0")}`,
  kind: "comment",
  createdAt: "2026-12-18T10:00:00.000Z",
  read: false,
  saved: false,
  actorName: "Kim de Vries",
  actorId: KIM,
  pageId: P1,
  pageTitle: "Zomeractie",
  itemOf: BORD,
  spaceId: null,
  spaceName: null,
  details: null,
  canReply: false,
  ...over,
});

describe("groepeer", () => {
  it("één regel per item, met samenvatting, wie, laatste moment en ongelezen", () => {
    const regels = groepeer(
      [
        m({ createdAt: "2026-12-18T09:00:00.000Z", canReply: true, details: { commentId: "c-oud" } }),
        m({ createdAt: "2026-12-18T11:00:00.000Z", canReply: true, details: { commentId: "c-nieuw" } }),
        m({ kind: "mention", createdAt: "2026-12-18T10:00:00.000Z", actorId: JOOST, actorName: "Joost Bakker" }),
        m({ kind: "change", createdAt: "2026-12-18T08:00:00.000Z", read: true, actorId: IK, actorName: "Ik" }),
        m({ pageId: P2, pageTitle: "Budget", itemOf: null, kind: "share", createdAt: "2026-12-17T08:00:00.000Z" }),
        m({ pageId: null, pageTitle: null, itemOf: null, kind: "space", createdAt: "2026-12-16T08:00:00.000Z" }),
      ],
      IK,
      { borden: new Map([[BORD, { titel: "Campagnes", persoonKolom: "Eigenaar" }]]), rechten: new Map([[P1, { reageren: true, bewerken: true }]]) },
    );
    expect(regels).toHaveLength(3);
    const [zomer, budget, los] = regels;
    expect(zomer).toMatchObject({ key: P1, titel: "Zomeractie", bord: "Campagnes", ongelezen: 3, laatste: "2026-12-18T11:00:00.000Z", antwoordOp: "c-nieuw", voorJou: true, magReageren: true, persoonKolom: "Eigenaar" });
    expect(zomer.ids).toHaveLength(4);
    expect(zomer.soorten).toEqual({ update: 2, vermelding: 1, wijziging: 1 });
    expect(zomer.wie.map((w) => w.naam)).toEqual(["Kim de Vries", "Joost Bakker"]);
    expect(samenvatting(zomer.soorten)).toBe("2 updates, 1 vermelding, 1 wijziging");
    expect(budget).toMatchObject({ key: P2, bord: null, voorJou: false, magReageren: false, persoonKolom: null });
    expect(los.key).toMatch(/^n:/);
  });

  it("later en terug: het vroegste later-moment telt, terug alleen bij ongelezen", () => {
    const [r] = groepeer(
      [
        m({ read: true, details: { later: { tot: "2026-12-22T08:00:00.000Z", ofEerder: true } } }),
        m({ read: true, details: { later: { tot: "2026-12-20T08:00:00.000Z", ofEerder: false } } }),
      ],
      IK,
    );
    expect(r.later).toEqual({ tot: "2026-12-20T08:00:00.000Z", ofEerder: false });
    const [t1] = groepeer([m({ details: { terugOm: "activiteit", terugOp: "2026-12-19T10:00:00.000Z", terugWie: "Kim de Vries", terugSoort: "comment" } })], IK);
    expect(t1.terug).toMatchObject({ om: "activiteit", wie: "Kim de Vries" });
    expect(terugReden(t1.terug!)).toBe("Kim reageerde");
    const [t2] = groepeer([m({ read: true, details: { terugOm: "tijd", terugOp: "2026-12-19T10:00:00.000Z" } })], IK);
    expect(t2.terug).toBeNull();
  });

  it("een vraag van een collega telt als voor jou, zolang hij ongelezen is; de deadline komt uit de context", () => {
    const [r] = groepeer([m({ vraag: true })], IK, { deadlines: new Map([[P1, "2026-12-25"]]) });
    expect(r).toMatchObject({ vraag: true, voorJou: true, deadline: "2026-12-25" });
    expect(deadlineTekst("2026-12-25", "2026-12-18")).toBe("deadline vr 25 dec");
    expect(groepeer([m({ vraag: true, read: true })], IK)[0]).toMatchObject({ vraag: false, voorJou: false, deadline: null });
  });

  it("noemt altijd de dag die je zelf koos, ook op die dag zelf", () => {
    // Maandag 21 december 2026, 9:00 in Amsterdam.
    const maandag = new Date("2026-12-21T08:00:00.000Z");
    expect(terugReden({ om: "tijd", op: maandag.toISOString(), tot: maandag.toISOString() }, maandag)).toBe("Je zei maandag 9:00");
    expect(terugReden({ om: "tijd", op: "", tot: "2026-12-10T08:00:00.000Z" }, maandag)).toBe("Je zei 10 dec 9:00");
    expect(herinneringTekst({ when: "set", at: "2026-12-21T09:00" }, maandag)).toBe("Herinnering: je zei maandag 9:00");
    expect(herinneringTekst({ when: "today" }, maandag)).toBeNull();
  });

  it("een pagina waar je niet meer bij kunt, groepeert op de echte id", () => {
    const a = m({ pageId: null, pageTitle: null });
    const b = m({ pageId: null, pageTitle: null });
    const regels = groepeer([a, b], IK, {}, new Map([[a.id, P1], [b.id, P1]]));
    expect(regels).toHaveLength(1);
    expect(regels[0].key).toBe(P1);
    expect(regels[0].pageId).toBeNull();
  });
});

describe("sorteer", () => {
  const regels = groepeer(
    [
      m({ pageId: "p-oud", createdAt: "2026-12-10T08:00:00.000Z" }),
      m({ pageId: "p-nieuw", createdAt: "2026-12-18T08:00:00.000Z" }),
      m({ pageId: "p-jou", kind: "mention", createdAt: "2026-12-12T08:00:00.000Z" }),
      m({ pageId: "p-terug", createdAt: "2026-12-01T08:00:00.000Z", details: { terugOm: "tijd", terugOp: "2026-12-19T08:00:00.000Z" } }),
    ],
    IK,
  );
  it("Te doen: terug van later, dan voor jou, dan nieuwste eerst", () => {
    expect(sorteer(regels, "todo").map((r) => r.key)).toEqual(["p-terug", "p-jou", "p-nieuw", "p-oud"]);
  });
  it("Afgehandeld en filters: nieuwste eerst", () => {
    expect(sorteer(regels, "done").map((r) => r.key)).toEqual(["p-nieuw", "p-jou", "p-oud", "p-terug"]);
  });
  it("Later: wat het eerst terugkomt eerst", () => {
    const later = groepeer(
      [m({ pageId: "x", read: true, details: { later: { tot: "2026-12-25T08:00:00.000Z" } } }), m({ pageId: "y", read: true, details: { later: { tot: "2026-12-20T08:00:00.000Z" } } })],
      IK,
    );
    expect(sorteer(later, "later").map((r) => r.key)).toEqual(["y", "x"]);
  });
});

describe("later-keuzes en de grens van 90 dagen", () => {
  it("vóór 12 uur: Vanmiddag 14:00, morgen, maandag en volgende week (Nederlandse tijd)", () => {
    // Vrijdag 18 december 2026, 10:00 in Amsterdam.
    const keuzes = laterKeuzes(new Date("2026-12-18T09:00:00.000Z"));
    expect(keuzes.map((k) => [k.key, k.tot])).toEqual([
      ["vandaag", "2026-12-18T13:00:00.000Z"],
      ["morgen", "2026-12-19T08:00:00.000Z"],
      ["maandag", "2026-12-21T08:00:00.000Z"],
      ["volgendeWeek", "2026-12-25T08:00:00.000Z"],
    ]);
    expect(keuzes[0].wanneer).toBe("14:00");
  });

  it("na 18 uur geen keuze voor vandaag; zondag valt maandag en morgen samen", () => {
    const zondag = laterKeuzes(new Date("2026-12-20T19:00:00.000Z"));
    expect(zondag.map((k) => k.key)).toEqual(["morgen", "volgendeWeek"]);
  });

  it("Vóór de deadline: de laatste werkdag ervoor, achteraan, en alleen als dat nog kan", () => {
    const vrijdag = new Date("2026-12-18T09:00:00.000Z");
    const met = (d: string | null) => laterKeuzes(vrijdag, d).find((k) => k.key === "deadline");
    expect(met("2026-12-24")).toMatchObject({ tot: "2026-12-23T08:00:00.000Z", wanneer: "wo 9:00" });
    expect(laterKeuzes(vrijdag, "2026-12-24").at(-1)?.key).toBe("deadline");
    // Maandag 28 december: de vrijdag ervoor is ook "Volgende week", dus geen dubbele keuze.
    expect(met("2026-12-28")).toBeUndefined();
    expect(met("2026-12-24T15:00")).toBeDefined();
    for (const d of [null, "2026-12-18", "2026-12-01", "2026-12-19", "2027-06-01"]) expect(met(d)).toBeUndefined();
  });

  it("laterFout: ongeldig, voorbij en verder dan 90 dagen", () => {
    const nu = new Date("2026-12-18T09:00:00.000Z");
    expect(laterFout("morgen", nu)).toMatch(/./);
    expect(laterFout("2026-12-18T08:00:00.000Z", nu)).toMatch(/./);
    expect(laterFout("2027-03-18T09:00:00.000Z", nu)).toBeNull();
    expect(laterFout("2027-03-18T09:00:01.000Z", nu)).toMatch(/90/);
  });
});

describe("navigeren", () => {
  it("na afhandelen de volgende, aan het eind de vorige, nooit niets zolang er iets staat", () => {
    expect(volgendeNa(["a", "b", "c"], "b")).toBe("c");
    expect(volgendeNa(["a", "b", "c"], "c")).toBe("b");
    expect(volgendeNa(["a"], "a")).toBeNull();
    expect(stap(["a", "b"], null, 1)).toBe("a");
    expect(stap(["a", "b"], "b", 1)).toBe("b");
    expect(stap(["a", "b"], "a", -1)).toBe("a");
  });

  it("meer laden voegt toe zonder dubbelen", () => {
    const [a, b] = groepeer([m({ pageId: "a" }), m({ pageId: "b" })], IK);
    expect(voegToe([a], [a, b]).map((r) => r.key)).toEqual(["a", "b"]);
  });

  it("wieTekst", () => {
    expect(wieTekst([{ naam: "Kim de Vries" }])).toBe("Kim");
    expect(wieTekst([{ naam: "Kim" }, { naam: "Joost" }])).toBe("Kim en Joost");
    expect(wieTekst([{ naam: "Kim" }, { naam: "Joost" }, { naam: "Sanne" }])).toBe("Kim, Joost en 1 ander");
  });
});
