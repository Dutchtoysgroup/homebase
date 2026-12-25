import { it } from "vitest";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, comments, notifications, pages, users } from "@/db/schema";
import { upsertUserFromLogin, ensurePrivateSpace, createPage, setPageIcon, sharePage, type CurrentUser } from "@/lib/access";
import { createTeamSpace, setTeamMember } from "@/lib/admin";
import { setTeamLead } from "@/lib/spaces";
import { addSubitem, createDatabase, createRow, getDatabase, saveSchema, updateRow } from "@/lib/databases";
import { addDays, newId, startSubitems, type DbSchema, type Option, type Property } from "@/lib/db-model";
import { localParts } from "@/lib/automation-model";
import { addNote, addTodoForItem, manageNoteLists, setTodoItem } from "@/lib/notes";
import { addComment } from "@/lib/comments";
import { writeContent } from "@/lib/api/content";
import { linkPages } from "@/lib/page-links";

// Demodata voor de UX-audit: collega's, teams, borden, to-do's, meldingen en gedeelde notities, met datums relatief
// aan vandaag. Alleen voor een lokale database; de vitest-setup wist die eerst. Draai via scripts/demo/run.sh.

const today = localParts(new Date()).day;
const dag = (n: number) => addDays(today, n);

type Key = "sanne" | "stef" | "nikita" | "daan" | "lotte" | "nieuw";
const P = {} as Record<Key, CurrentUser>;
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({
  id: u.id,
  isAdmin: u.isAdmin,
  active: u.active,
  name: u.name,
  email: u.email,
});

/** Tijdstip van de database, om alles wat een actie maakte daarna terug in de tijd te zetten. */
const klok = async () => (await db.execute<{ t: string }>(sql`SELECT clock_timestamp()::text AS t`))[0].t;

/** Voer een actie uit en zet de meldingen en updates die hij maakte `uren` terug (zoals echt gebeurd). */
async function geleden<T>(uren: number, fn: () => Promise<T>): Promise<T> {
  const t0 = new Date(await klok());
  const out = await fn();
  const t = sql`now() - make_interval(mins => ${Math.round(uren * 60)})`;
  await db.update(notifications).set({ createdAt: t }).where(gte(notifications.createdAt, t0));
  await db.update(comments).set({ createdAt: t }).where(gte(comments.createdAt, t0));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Borden
// ---------------------------------------------------------------------------------------------

interface Item {
  t: string;
  g: string;
  o?: Key[];
  s?: string | null;
  due?: number | null;
  tijd?: string;
  sub?: { t: string; o?: Key[]; s?: string; due?: number }[];
  extra?: (props: Record<string, Property>) => Record<string, unknown>;
}

async function bord(
  door: Key,
  spaceId: string,
  title: string,
  groepen: [string, Option["color"]][],
  items: Item[],
  opts: { extraStatus?: [string, Option["color"]][]; extraProps?: Property[] } = {},
) {
  const me = P[door];
  const id = (await createDatabase(me, { spaceId }, { title, template: "bord" })).id;
  let schema = (await getDatabase(me, id)).schema as DbSchema;
  schema = structuredClone(schema);
  const gp = schema.properties.find((p) => p.id === schema.board!.groupProperty)!;
  gp.options = groepen.map(([name, color]) => ({ id: newId("o"), name, color }));
  const st = schema.properties.find((p) => p.type === "status")!;
  for (const [name, color] of opts.extraStatus ?? []) st.options = [...st.options!, { id: newId("o"), name, color, group: "doing" }];
  schema.properties.push(...(opts.extraProps ?? []));
  schema = startSubitems(schema, id).schema;
  await saveSchema(me, id, schema);
  schema = (await getDatabase(me, id)).schema;

  const find = (type: string, level: "item" | "subitem") => schema.properties.find((p) => p.type === type && p.level === level)!;
  const owner = find("person", "item");
  const status = find("status", "item");
  const due = find("date", "item");
  const subOwner = find("person", "subitem");
  const subStatus = find("status", "subitem");
  const subDue = find("date", "subitem");
  const group = schema.properties.find((p) => p.id === schema.board!.groupProperty)!;
  const opt = (p: Property, name: string) => {
    const o = p.options!.find((x) => x.name === name);
    if (!o) throw new Error(`Optie ${name} bestaat niet in ${p.name}`);
    return o.id;
  };
  const byName = Object.fromEntries(schema.properties.map((p) => [p.name, p]));

  const ids: Record<string, string> = {};
  for (const it of items) {
    const owners = it.o ?? [];
    // Wie het item maakt: Sanne als ze erbij staat (dan krijgt zij er geen melding van), anders de eerste eigenaar.
    const maker = owners.includes("sanne") ? "sanne" : (owners[0] ?? door);
    const props: Record<string, unknown> = { [group.id]: opt(group, it.g) };
    if (owners.length) props[owner.id] = owners.map((k) => P[k].id);
    if (it.s) props[status.id] = opt(status, it.s);
    if (it.due !== undefined && it.due !== null) props[due.id] = { start: dag(it.due) + (it.tijd ? `T${it.tijd}` : "") };
    Object.assign(props, it.extra?.(byName) ?? {});
    const row = await createRow(P[maker], id, { title: it.t, props });
    ids[it.t] = row.id;
    for (const s of it.sub ?? []) {
      const sp: Record<string, unknown> = {};
      if (s.o?.length) sp[subOwner.id] = s.o.map((k) => P[k].id);
      if (s.s) sp[subStatus.id] = opt(subStatus, s.s);
      if (s.due !== undefined) sp[subDue.id] = { start: dag(s.due) };
      await addSubitem(P[maker], row.id, { title: s.t, props: sp });
    }
  }
  // Items zijn de afgelopen twee weken gemaakt, niet allemaal nu.
  let n = 0;
  for (const rowId of Object.values(ids)) {
    const t = sql`now() - make_interval(hours => ${24 + ((n++ * 37) % 300)})`;
    await db.update(pages).set({ createdAt: t, updatedAt: t }).where(eq(pages.id, rowId));
  }
  return { id, ids, owner, schema };
}

const LIJSTEN = [
  ["Taken", "task", "blue"], ["Instagram", "note", "pink"], ["TikTok", "note", "purple"],
  ["Fotoshoots", "note", "orange"], ["School", "note", "blue"], ["Vergadering", "note", "yellow"],
] as const;

it("demodata vullen", async () => {
  // --- Collega's ---------------------------------------------------------------------------------
  const mensen: [Key, string, string, boolean][] = [
    ["sanne", "Sanne de Vries", "sanne@exittoys.test", true],
    ["stef", "Stef Bakker", "stef@exittoys.test", false],
    ["nikita", "Nikita Jansen", "nikita@exittoys.test", false],
    ["daan", "Daan Visser", "daan@exittoys.test", false],
    ["lotte", "Lotte Smit", "lotte@exittoys.test", false],
  ];
  for (const [key, name, email, isAdmin] of mensen) {
    const u = await upsertUserFromLogin({ entraOid: null, email, name, isAdmin });
    const [x] = await db
      .update(users)
      .set({ privacyAcceptedAt: new Date(), tourDoneAt: new Date() })
      .where(eq(users.id, u.id))
      .returning();
    P[key] = cu(x);
    // Deze collega's werken er al langer: geen eerste stappen of startpakket, wel de lijsten van toen (Algemeen heeft iedereen).
    await db.delete(appSettings).where(eq(appSettings.key, `nieuw:${u.id}`));
    for (const [lijst, type, color] of LIJSTEN) await manageNoteLists(P[key], { action: "create_list", name: lijst, type, color });
  }
  // De nieuwe collega: precies zoals een eerste login, zonder privacymelding of rondleiding afgerond.
  P.nieuw = cu(await upsertUserFromLogin({ entraOid: null, email: "nieuwe@exittoys.test", name: "Nieuwe Collega", onboarding: true }));
  const { sanne, stef, nikita, daan, lotte } = P;

  // --- Teams -----------------------------------------------------------------------------------
  const marketing = await createTeamSpace(sanne, "Marketing");
  for (const k of ["nikita", "lotte", "daan"] as Key[]) await setTeamMember(sanne, marketing.id, P[k].id, "edit");
  await setTeamLead(sanne, marketing.id, nikita.id, true);
  const b2c = await createTeamSpace(sanne, "B2C Webshops Paid");
  for (const k of ["stef", "daan", "nieuw"] as Key[]) await setTeamMember(sanne, b2c.id, P[k].id, "edit");
  await setTeamLead(sanne, b2c.id, stef.id, true);
  const stagiairs = await createTeamSpace(sanne, "Stagiairs");
  await setTeamMember(sanne, stagiairs.id, lotte.id, "edit");
  await setTeamLead(sanne, stagiairs.id, sanne.id, true);

  // --- Borden ----------------------------------------------------------------------------------
  const cp = await bord(
    "nikita",
    marketing.id,
    "Campagneplanning",
    [
      ["Deze week", "blue"],
      ["Volgende week", "green"],
      ["Later", "purple"],
    ],
    [
      { t: "Kerstcampagne social ads live zetten", g: "Deze week", o: ["sanne"], s: "In de maak", due: -2, sub: [{ t: "Advertentieteksten NL", o: ["sanne"], s: "Volledig afgerond", due: -3 }, { t: "Advertentieteksten DE", o: ["lotte"], s: "In de maak", due: -1 }] },
      { t: "Black Friday nabeschouwing schrijven", g: "Deze week", o: ["sanne"], s: "Feedback nodig", due: -1 },
      { t: "Nieuwsbrief januari: onderwerpen kiezen", g: "Deze week", o: ["sanne", "nikita"], s: "Nog niet gestart", due: 0, sub: [{ t: "Statistieken december ophalen", o: ["lotte"], due: 0 }] },
      { t: "Banners trampolines voorjaar aanleveren", g: "Deze week", o: ["sanne"], s: "Wacht op akkoord van de leverancier", due: 0, tijd: "15:00" },
      { t: "Influencerlijst Q1 bijwerken", g: "Deze week", o: ["lotte"], s: "In de maak", due: 1 },
      { t: "Landingspagina speeltoestellen herschrijven", g: "Deze week", o: ["daan"], s: "Herzien", due: -3 },
      { t: "Fotoshoot zandbakken plannen", g: "Deze week", o: ["nikita"], s: "Vastgelopen", due: 2 },
      { t: "Black Friday-resultaten delen met het team", g: "Deze week", o: ["sanne"], s: "Volledig afgerond", due: -4 },
      { t: "Retargetingcampagne evalueren", g: "Volgende week", o: ["sanne"], s: "Klaar voor lancering", due: 3 },
      { t: "Social kalender februari opzetten", g: "Volgende week", o: ["sanne", "lotte"], due: 9 },
      { t: "Persbericht nieuwe Tiki-collectie", g: "Volgende week", o: ["nikita"], s: "Nog niet gestart", due: 6 },
      { t: "Q1-budget per kanaal verdelen", g: "Volgende week", o: ["sanne"], s: "Wacht op akkoord van de leverancier", due: 5 },
      { t: "UGC-video's verzamelen", g: "Volgende week", o: ["lotte"], s: "In de maak", due: 7 },
      { t: "Voorjaarscampagne: concept en moodboard", g: "Later", o: ["sanne"], s: "Nog niet gestart", due: 14, sub: [{ t: "Moodboard maken", o: ["nikita"] }, { t: "Briefing fotograaf schrijven", o: ["sanne"], due: 10 }] },
      { t: "Merkonderzoek NL/DE uitzetten", g: "Later", o: ["sanne"], due: 25 },
      { t: "Pinterest-strategie uitwerken", g: "Later", o: ["sanne"] },
      { t: "Reviews verwerken in productpagina's", g: "Later", o: ["daan"] },
      { t: "Moederdag-actie bedenken", g: "Later", o: ["sanne"] },
      { t: "Samenwerking met speeltuinblog verkennen", g: "Later", o: ["nikita", "sanne"] },
      { t: "Najaarsplanning 2027 voorbereiden", g: "Later" },
    ],
    { extraStatus: [["Wacht op akkoord van de leverancier", "yellow"]] },
  );

  const kanaal: Property = {
    id: newId("p"),
    name: "Kanaal",
    type: "select",
    options: [
      { id: newId("o"), name: "Instagram", color: "pink" },
      { id: newId("o"), name: "TikTok", color: "gray" },
      { id: newId("o"), name: "Nieuwsbrief", color: "orange" },
      { id: newId("o"), name: "Blog", color: "blue" },
      { id: newId("o"), name: "Pinterest", color: "red" },
    ],
  };
  const k = (name: string) => (props: Record<string, Property>) => ({ [props.Kanaal.id]: props.Kanaal.options!.find((o) => o.name === name)!.id });
  const ck = await bord(
    "nikita",
    marketing.id,
    "Contentkalender",
    [
      ["December", "red"],
      ["Januari", "blue"],
      ["Ideeën", "gray"],
    ],
    [
      { t: "Reel: trampoline in de sneeuw", g: "December", o: ["lotte"], s: "Live", due: -6, extra: k("Instagram") },
      { t: "Blog: speeltoestel winterklaar maken", g: "December", o: ["daan"], s: "In de maak", due: 1, extra: k("Blog") },
      { t: "Nieuwsbrief: last-minute cadeaus", g: "December", o: ["sanne"], s: "Klaar voor lancering", due: 0, extra: k("Nieuwsbrief") },
      { t: "Instagram-story kerstwinactie", g: "December", o: ["nikita"], s: "In de maak", due: 2, extra: k("Instagram") },
      { t: "TikTok: unboxing Aksent-speelhuis", g: "Januari", o: ["lotte"], s: "Nog niet gestart", due: 9, extra: k("TikTok") },
      { t: "Blog: goede voornemens buiten spelen", g: "Januari", o: ["sanne"], s: "Feedback nodig", due: 3, extra: k("Blog") },
      { t: "Nieuwsbrief januari versturen", g: "Januari", o: ["sanne", "nikita"], s: "Nog niet gestart", due: 12, extra: k("Nieuwsbrief") },
      { t: "Carrousel: 5 tips voor een veilige trampoline", g: "Januari", o: ["nikita"], due: 15, extra: k("Instagram") },
      { t: "Pinterest-borden voorjaar", g: "Ideeën", o: ["sanne"], extra: k("Pinterest") },
      { t: "Klantverhalen-serie", g: "Ideeën" },
      { t: "Behind the scenes in het magazijn", g: "Ideeën", o: ["lotte"], extra: k("TikTok") },
      { t: "Samenwerking met kinderopvang", g: "Ideeën", o: ["sanne"] },
    ],
    { extraProps: [kanaal] },
  );

  const budget: Property = { id: newId("p"), name: "Budget", type: "number", numberSummary: "sum" } as Property;
  const b = (n: number) => (props: Record<string, Property>) => ({ [props.Budget.id]: n });
  const ga = await bord(
    "stef",
    b2c.id,
    "Google Ads NL/BE",
    [
      ["Te doen", "blue"],
      ["Lopend", "green"],
      ["Wachten", "orange"],
    ],
    [
      { t: "Budget januari herverdelen", g: "Te doen", o: ["sanne"], s: "In de maak", due: -1, extra: b(12000) },
      { t: "Zoekwoorden trampolines uitbreiden", g: "Te doen", o: ["stef"], s: "In de maak", due: 2 },
      { t: "Shopping-campagne BE splitsen per categorie", g: "Te doen", o: ["stef", "sanne"], s: "Vastgelopen", due: -6, extra: b(4500) },
      { t: "Negatieve zoekwoorden opschonen", g: "Lopend", o: ["daan"], s: "Doorlopend" },
      { t: "Performance Max testen voor zwembaden", g: "Wachten", o: ["sanne"], s: "Klaar voor lancering", due: 8, extra: b(3000) },
      { t: "Advertentieteksten Tiki-collectie", g: "Te doen", o: ["daan"], s: "Nog niet gestart", due: 4 },
      { t: "Conversiemeting controleren na Consent Mode", g: "Te doen", o: ["sanne"], due: 2 },
      { t: "Biedstrategie Kerst evalueren", g: "Wachten", o: ["stef"], s: "Feedback nodig", due: 10 },
      { t: "Merkcampagne BE opzetten", g: "Wachten", o: ["sanne"], extra: b(2000) },
      { t: "Rapportage december maken", g: "Te doen", o: ["stef"], due: 9 },
    ],
    { extraProps: [budget] },
  );

  const fd = await bord(
    "stef",
    b2c.id,
    "Feed & Merchant Center",
    [
      ["Fouten", "red"],
      ["Verbeteringen", "blue"],
      ["Later", "gray"],
    ],
    [
      { t: "Afgekeurde producten Merchant Center oplossen", g: "Fouten", o: ["stef"], s: "In de maak", due: 1 },
      { t: "GTIN's ontbreken bij 40 artikelen", g: "Fouten", o: ["daan"], s: "Vastgelopen", due: -2 },
      { t: "Prijsverschillen feed en webshop", g: "Fouten", o: ["stef"], s: "Herzien", due: 0 },
      { t: "Producttitels optimaliseren (top 100)", g: "Verbeteringen", o: ["sanne"], s: "Nog niet gestart", due: 20 },
      { t: "Custom labels voor marge toevoegen", g: "Verbeteringen", o: ["stef"], due: 6 },
      { t: "Feed voor Bol.com controleren", g: "Verbeteringen", o: ["daan"], s: "In de maak", due: 3 },
      { t: "Afbeeldingen zonder achtergrond testen", g: "Later", o: ["sanne"] },
      { t: "Supplemental feed voor acties", g: "Later", o: ["stef"] },
      { t: "Productreviews koppelen", g: "Later" },
      { t: "Feedregels documenteren", g: "Later", o: ["sanne"], s: "Volledig afgerond", due: -10 },
    ],
  );

  const so = await bord(
    "sanne",
    stagiairs.id,
    "Stageopdrachten",
    [
      ["Lopend", "blue"],
      ["Afgerond", "green"],
    ],
    [
      { t: "Concurrentieanalyse speeltoestellen", g: "Lopend", o: ["lotte"], s: "In de maak", due: 5 },
      { t: "Presentatie stage-onderzoek", g: "Lopend", o: ["lotte"], s: "Nog niet gestart", due: 20 },
      { t: "Feedbackgesprek halverwege", g: "Lopend", o: ["sanne", "lotte"], due: 2 },
      { t: "Leerdoelen bijwerken", g: "Lopend", o: ["lotte"], s: "Feedback nodig", due: -1 },
      { t: "Social-media-audit", g: "Afgerond", o: ["lotte"], s: "Volledig afgerond", due: -12 },
      { t: "Stagebeoordeling invullen", g: "Lopend", o: ["sanne"] },
    ],
  );

  // --- Pagina's in Marketing --------------------------------------------------------------------
  const merk = await createPage(sanne, { spaceId: marketing.id, title: "Merk & strategie" });
  await setPageIcon(sanne, merk.id, "🧭");
  await writeContent(sanne, merk.id, {
    mode: "replace",
    markdown: [
      "# Waar we voor staan",
      "EXIT Toys maakt buitenspeelgoed dat kinderen naar buiten haalt: trampolines, speeltoestellen, zandbakken en zwembaden. Stevig, veilig en met oog voor design.",
      "## Onze doelgroep",
      "- Ouders met kinderen van 3 tot 12 jaar, met een tuin",
      "- Grootouders die een cadeau zoeken dat jaren meegaat",
      "- Kinderopvang en scholen (zakelijk)",
      "## Kernboodschappen 2027",
      "1. **Buiten spelen is beter spelen.** Bewegen, fantasie en samen spelen.",
      "2. **Gemaakt om lang mee te gaan.** Tien jaar garantie op de frames.",
      "3. **Veilig zonder gedoe.** Getest volgens EN 71 en makkelijk op te bouwen.",
      "## Kanalen",
      "Webshops in twaalf landen, Bol.com, Amazon en retailers. Paid social en Google Ads dragen het grootste deel van de groei; de nieuwsbrief en de blog zorgen voor herhaalaankopen.",
    ].join("\n\n"),
  });
  const tone = await createPage(sanne, { parentId: merk.id, title: "Tone of voice" });
  await writeContent(sanne, tone.id, {
    mode: "replace",
    markdown: [
      "We schrijven zoals we praten: warm, enthousiast en duidelijk. Geen vakjargon.",
      "- Spreek ouders aan met **je**, nooit met u",
      "- Korte zinnen, actieve werkwoorden",
      "- Humor mag, maar nooit ten koste van veiligheid",
      "**Wel:** \"Klaar voor een zomer vol sprongen?\"",
      "**Niet:** \"Profiteer nu van onze unieke aanbieding!\"",
    ].join("\n\n"),
  });
  const briefing = await createPage(nikita, { spaceId: marketing.id, title: "Campagnebriefing voorjaar 2027" });
  await setPageIcon(nikita, briefing.id, "🌷");
  await writeContent(nikita, briefing.id, {
    mode: "replace",
    markdown: [
      "## Doel",
      "Het voorjaarsseizoen openen met trampolines en speeltoestellen, en 20% meer omzet dan voorjaar 2026.",
      "## Planning",
      "- Concept en moodboard: half januari",
      "- Fotoshoot: begin februari",
      "- Livegang: 1 maart, in alle webshops tegelijk",
      "## Uitgangspunten",
      "Volg de kernboodschappen en de tone of voice uit onze merkpagina:",
    ].join("\n\n"),
  });
  await linkPages(nikita, briefing.id, merk.id);
  await linkPages(nikita, briefing.id, tone.id);

  const welkom = await createPage(sanne, { spaceId: stagiairs.id, title: "Welkom, stagiairs!" });
  await setPageIcon(sanne, welkom.id, "👋");
  await writeContent(sanne, welkom.id, {
    mode: "replace",
    markdown: "Fijn dat je er bent. Op het bord **Stageopdrachten** staat waar je aan werkt. Vragen? Stel ze in een update en noem Sanne met @.",
  });

  // --- Notities en to-do's ------------------------------------------------------------------------
  await manageNoteLists(sanne, { action: "create_folder", name: "Werk" });
  await manageNoteLists(sanne, { action: "create_list", name: "Campagnes", type: "task", color: "orange", folder: "Werk" });
  await manageNoteLists(sanne, { action: "create_list", name: "Ideeën", type: "note", color: "yellow", folder: "Werk" });

  const todo = (u: CurrentUser, title: string, deadline: number | null, extra: Partial<Parameters<typeof addNote>[1]> = {}) =>
    addNote(u, { title, list: "Taken", deadline: deadline === null ? null : dag(deadline), ...extra });

  // Sanne: 3 te laat, 2 vandaag, 5 verspreid, 15 zonder datum.
  await todo(sanne, "Declaratie november indienen", -3);
  await todo(sanne, "Offerte fotograaf beantwoorden", -1, { priority: "hoog" });
  await todo(sanne, "Inloggegevens Klaviyo delen met Lotte", -2);
  await todo(sanne, "Weekupdate naar Stef sturen", 0, { priority: "middel" });
  await todo(sanne, "Agenda maandagoverleg maken", 0);
  await todo(sanne, "Bol.com-campagne verlengen", 1, { list: "Campagnes" });
  const beoordeling = await todo(sanne, "Stagebeoordeling Lotte voorbereiden", 2);
  await setTodoItem(sanne, beoordeling.id, so.ids["Stagebeoordeling invullen"]);
  await todo(sanne, "Lunch met Daan inplannen", 4);
  await todo(sanne, "Jaarplan 2027: eerste versie", 9, { list: "Campagnes", priority: "hoog" });
  await todo(sanne, "Kwartaalcijfers Q4 verzamelen", 16);
  await addTodoForItem(sanne, ga.ids["Budget januari herverdelen"], "Cijfers BE naast NL leggen", null);
  for (const t of [
    "Boek 'Building a StoryBrand' uitlezen",
    "Nieuwe laptoptas bestellen",
    "Idee: winactie met kinderopvang uitwerken",
    "Oude export opruimen",
    "Contactpersoon Intertoys opzoeken",
    "Teksten FAQ-pagina nalopen",
    "Cursus GA4 afronden",
    "Mappen in SharePoint ordenen",
    "UTM-afspraken vastleggen",
    "Feedbackformulier voor stagiairs maken",
    "Prijzen drukwerk vergelijken",
    "Canva-sjablonen bijwerken",
    "LinkedIn-post over het teamuitje",
  ])
    await todo(sanne, t, null);
  await todo(sanne, "Productfoto's Tiki-collectie nalopen", null, { list: "Campagnes" });

  await addNote(sanne, {
    title: "Notulen teamoverleg Marketing",
    list: "Vergadering",
    pinned: true,
    markdown: [
      "**Aanwezig:** Sanne, Nikita, Daan, Lotte",
      "## Besproken",
      "- Kerstcampagne loopt goed: ROAS 4,2 op Meta, iets lager op Google Shopping.",
      "- De nieuwsbrief van januari krijgt een thema: goede voornemens, meer buiten spelen.",
      "- Lotte neemt de UGC-video's over; Daan helpt met de landingspagina.",
      "## Afspraken",
      "- Sanne verdeelt het Q1-budget per kanaal vóór de volgende sprint.",
      "- Nikita plant de fotoshoot voor de zandbakken.",
      "- Volgende keer: evaluatie Black Friday met de cijfers van Bol.com erbij.",
    ].join("\n\n"),
  });
  await addNote(sanne, {
    title: "Ideeën voorjaarscampagne",
    list: "Ideeën",
    markdown: [
      "- Ouders laten vertellen over hun eerste lentedag in de tuin (UGC)",
      "- Countdown naar de eerste warme dag, met weerdata per land",
      "- Samenwerking met een speeltuinblog of kinderopvang",
      "- Bundel: trampoline + veiligheidsnet + ladder met vaste korting",
      "- Pinterest-borden per tuintype (klein, gezin, groot)",
    ].join("\n"),
  });
  const tipsLotte = await addNote(sanne, {
    title: "Tips voor je eerste weken",
    list: "Algemeen",
    markdown: "Kijk elke ochtend in Mijn werk wat er vandaag moet. Zet vragen als update bij het item zelf, dan blijft alles bij elkaar. En: vraag het gewoon, niemand verwacht dat je alles al weet.",
  });
  await addNote(sanne, {
    title: "Leesvoer en inspiratie",
    list: "Algemeen",
    markdown: "- Think with Google: retail-trends 2027\n- Nieuwsbrief van Lenny over groei\n- Podcast: Marketingtijd, aflevering over merkbekendheid",
  });

  // Stef, Nikita, Daan en Lotte: een paar eigen to-do's.
  await todo(stef, "Facturen Google Ads controleren", -1);
  await todo(stef, "Script voor budgetwaarschuwing testen", 0);
  await todo(stef, "Merchant Center-meldingen nalopen", 2);
  await todo(stef, "Kennissessie Performance Max voorbereiden", 7);
  await todo(stef, "Accountstructuur BE schetsen", null);
  await todo(nikita, "Fotograaf bellen over de planning", 0);
  await todo(nikita, "Moodboard voorjaar afmaken", 3);
  await todo(nikita, "Pers-lijst bijwerken", null);
  await todo(nikita, "Instagram-statistieken exporteren", -2);
  await todo(nikita, "Briefing copywriter schrijven", 5);
  await todo(daan, "Landingspagina in staging zetten", 1);
  await todo(daan, "GTIN-lijst opvragen bij inkoop", -1);
  await todo(lotte, "Ideeën UGC-video's uitschrijven", 1);
  await todo(lotte, "Leerdoelen naar school mailen", -1);
  await todo(lotte, "Reflectieverslag week 6", 3);

  // --- Delen ---------------------------------------------------------------------------------------
  const notulenNikita = await addNote(nikita, {
    title: "Notulen contentoverleg",
    list: "Vergadering",
    markdown: "- Thema januari: goede voornemens\n- Lotte maakt drie reels over buiten spelen in de winter\n- **Actie Sanne:** cijfers Black Friday aanleveren voor de nabeschouwing",
  });
  const fotoshoot = await todo(nikita, "Briefing fotoshoot voorjaar", 5);
  await writeContent(nikita, fotoshoot.id, { mode: "replace", markdown: "Locatie, modellen en de shotlist staan hieronder. Sanne, wil jij de producten kiezen?\n\n- Trampoline Silhouette\n- Speeltoestel Aksent\n- Zandbak Aksent" });
  const stefPrivé = await ensurePrivateSpace(stef);
  const werkwijze = await createPage(stef, { spaceId: stefPrivé.id, title: "Werkwijze Google Ads" });
  await setPageIcon(stef, werkwijze.id, "📈");
  await writeContent(stef, werkwijze.id, {
    mode: "replace",
    markdown: [
      "## Naamgeving campagnes",
      "`LAND_TYPE_CATEGORIE_DOEL`, bijvoorbeeld `NL_SHOP_TRAMPOLINES_ROAS`.",
      "## Wekelijkse controle",
      "1. Budgetten en uitputting per land",
      "2. Zoektermenrapport: nieuwe negatieve zoekwoorden",
      "3. Afgekeurde producten in Merchant Center",
      "## Wie doet wat",
      "Stef: structuur en biedingen. Daan: teksten en zoekwoorden. Sanne: budget en rapportage.",
    ].join("\n\n"),
  });
  const checklist = await addNote(stef, {
    title: "Checklist feedfouten",
    list: "Algemeen",
    markdown: "- [ ] GTIN aanwezig\n- [ ] Prijs gelijk aan webshop\n- [ ] Afbeelding zonder tekst\n- [ ] Voorraadstatus klopt",
  });

  // --- Inbox van Sanne: meldingen door echte acties van anderen, verspreid over de afgelopen dagen ---------
  const mention = (u: CurrentUser, rowId: string, body: string, parentId?: string) =>
    addComment(u, rowId, { body, mentions: body.includes("@Sanne de Vries") ? [sanne.id] : [], ...(parentId ? { parentId } : {}) });

  await geleden(70, () => mention(daan, ga.ids["Shopping-campagne BE splitsen per categorie"], "@Sanne de Vries de BE-shopping staat nog vast op de feed. Zie het bord Feed & Merchant Center."));
  const bf1 = await geleden(50, () =>
    mention(nikita, cp.ids["Black Friday nabeschouwing schrijven"], "@Sanne de Vries kun je de cijfers van Bol.com nog toevoegen? Dan stuur ik hem vrijdag rond."),
  );
  await geleden(48, () => sharePage(nikita, notulenNikita.id, sanne.id, "edit"));
  await geleden(30, () => mention(stef, fd.ids["Producttitels optimaliseren (top 100)"], "@Sanne de Vries wil jij de top 100 bepalen op basis van omzet? Dan pak ik de titels op."));
  await geleden(29, () => sharePage(stef, werkwijze.id, sanne.id, "comment"));
  await geleden(28, () => updateRow(nikita, cp.ids["Fotoshoot zandbakken plannen"], { props: { [cp.owner.id]: [nikita.id, sanne.id] } }));
  await geleden(26, () =>
    mention(daan, cp.ids["Black Friday nabeschouwing schrijven"], "De Google Ads-cijfers staan erin, @Sanne de Vries. ROAS was 5,1 op de vrijdag zelf."),
  );
  await geleden(20, () =>
    mention(stef, ga.ids["Budget januari herverdelen"], "@Sanne de Vries de CPC's in België lopen op. Kunnen we 15% van NL naar BE schuiven?"),
  );
  await geleden(19, () => mention(daan, ga.ids["Budget januari herverdelen"], "Eens met Stef, de ROAS in BE is al drie weken hoger."));
  await geleden(12, () => updateRow(stef, fd.ids["Afgekeurde producten Merchant Center oplossen"], { props: { [fd.owner.id]: [stef.id, sanne.id] } }));
  await geleden(8, () => sharePage(nikita, fotoshoot.id, sanne.id, "edit"));
  await geleden(6, () => sharePage(stef, checklist.id, sanne.id, "edit"));
  await geleden(5, () => mention(lotte, so.ids["Leerdoelen bijwerken"], "@Sanne de Vries ik heb mijn leerdoelen bijgewerkt. Wil je ernaar kijken voor ons gesprek?"));
  await geleden(4, () => updateRow(daan, ck.ids["Blog: speeltoestel winterklaar maken"], { props: { [ck.owner.id]: [daan.id, sanne.id] } }));
  await geleden(3, () =>
    mention(lotte, cp.ids["Black Friday nabeschouwing schrijven"], "@Sanne de Vries zal ik de cijfers van Instagram en TikTok er ook bij zetten?"),
  );
  await geleden(2, () => mention(nikita, cp.ids["Black Friday nabeschouwing schrijven"], "Top, dank jullie! Ik wacht nog even op de Bol.com-cijfers.", bf1.id));
  await geleden(1, () =>
    mention(nikita, ck.ids["Nieuwsbrief: last-minute cadeaus"], "@Sanne de Vries de nieuwsbrief staat klaar in Klaviyo. Kun je hem vandaag nog checken?"),
  );

  // Sanne deelt zelf een notitie met Lotte.
  await geleden(30, () => sharePage(sanne, tipsLotte.id, lotte.id, "comment"));

  // Wat ouder is dan een dag, heeft Sanne al gezien.
  await db
    .update(notifications)
    .set({ readAt: sql`${notifications.createdAt} + interval '30 minutes'` })
    .where(and(eq(notifications.userId, sanne.id), lt(notifications.createdAt, sql`now() - interval '24 hours'`)));

}, 600_000);
