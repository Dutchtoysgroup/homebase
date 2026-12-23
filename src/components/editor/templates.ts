/**
 * Inhoud van sjabloonpagina's. De server vult een pagina hiermee bij het aanmaken
 * (zie fillTemplate in src/lib/api/content.ts en setTemplate in src/lib/docs.ts). Teksten komen uit het huidige Notion-sjabloon van de stagiairs.
 * Alleen nieuwe pagina's krijgen deze inhoud; pagina's die al bestaan blijven zoals ze zijn. Verwijs naar schermen met
 * hun huidige naam (Mijn werk, Borden, Notities & taken, Inbox); tests/verwijzingen.test.ts bewaakt dat.
 */
import { t } from "@/lib/teksten";

type B = Record<string, unknown>;

const tekst = (text: string, styles: Record<string, boolean> = {}) => ({ type: "text", text, styles });
const p = (...content: (string | B)[]): B => ({ type: "paragraph", content: content.map((c) => (typeof c === "string" ? tekst(c) : c)) });
const h = (level: 1 | 2 | 3, text: string): B => ({ type: "heading", props: { level }, content: text });
const bullet = (...content: (string | B)[]): B => ({ type: "bulletListItem", content: content.map((c) => (typeof c === "string" ? tekst(c) : c)) });
const num = (text: string): B => ({ type: "numberedListItem", content: text });
const check = (text: string): B => ({ type: "checkListItem", content: text });
const toggle = (text: string, children: B[]): B => ({ type: "toggleListItem", content: text, children });
const mention = (id: string, label: string): B => ({ type: "mention", props: { kind: "page", targetId: id, label } });
const database = (databaseId: string, viewId = ""): B => ({ type: "database", props: { databaseId, viewId } });
const callout = (text: string): B => ({ type: "quote", content: text });

// De server (Azure) draait in UTC; sjablonen worden daar gevuld, dus de datum altijd in Nederlandse tijd.
const TZ = "Europe/Amsterdam";

export function todayLong() {
  return new Date().toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long", timeZone: TZ });
}

export function logbookDay(): B[] {
  const d = todayLong();
  return [h(3, d.charAt(0).toUpperCase() + d.slice(1)), bullet("")];
}

export type TemplateName = "welcome" | "werkplek" | "tips" | "logboek" | "notulen" | "contentplanning" | "idee" | "dashboard";

export function templateBlocks(name: TemplateName, refs: Record<string, string> = {}): B[] {
  switch (name) {
    case "werkplek":
      return [
        p(t("sjabloon.werkplek.jeStartpuntVoorElke")),
        {
          type: "columnList",
          children: [
            {
              type: "column",
              props: { width: 0.75 },
              children: [
                // Vóór 1.28 een losse To Do; daarna je Notities & taken als blok.
                refs.todo ? database(refs.todo) : database(refs.notes, refs.notesView ?? ""),
                p(tekst(t("sjabloon.werkplek.zetElkeOchtendOf"), { italic: true })),
                h(2, t("sjabloon.werkplek.belangrijkeDocumentenEnLinkjes")),
                toggle(t("sjabloon.werkplek.notities"), [p(mention(refs.notes, t("sjabloon.werkplek.notities")), t("sjabloon.werkplek.tipMaakDeTitel"))]),
                toggle(t("sjabloon.werkplek.toolsEnLinkjes"), [bullet(t("sjabloon.werkplek.boxBestanden")), bullet(t("sjabloon.werkplek.bordenInHomebaseProjecten")), bullet(t("sjabloon.werkplek.canvaEnAdobeOntwerpen")), bullet(t("sjabloon.werkplek.weavyAiBeelden"))]),
                toggle(t("sjabloon.werkplek.tipsEnTricks"), [p(mention(refs.tips, t("sjabloon.werkplek.tipsEnTricks")))]),
                toggle(t("sjabloon.werkplek.belangrijkeDocumenten"), [p(t("sjabloon.werkplek.sleepHierDocumentenIn"))]),
                h(2, t("sjabloon.werkplek.mijlpalen")),
                p(mention(refs.projects, t("sjabloon.werkplek.afgerondeProjecten")), " · ", mention(refs.logbook, t("sjabloon.werkplek.logboek"))),
              ],
            },
            {
              type: "column",
              props: { width: 1.25 },
              children: [
                ...(refs.calendar
                  ? [database(refs.calendar)]
                  : [h(2, t("sjabloon.werkplek.planning")), p(t("sjabloon.werkplek.jePlanningStaatIn"), tekst(t("sjabloon.werkplek.kalender"), { bold: true }), t("sjabloon.werkplek.omJeWeekTe"), tekst(t("sjabloon.werkplek.vandaag"), { bold: true }), t("sjabloon.werkplek.voorWatErNu"))]),
                h(2, t("sjabloon.werkplek.contacten")),
                {
                  type: "table",
                  content: {
                    type: "tableContent",
                    headerRows: 1,
                    rows: [{ cells: [t("sjabloon.werkplek.wie"), t("sjabloon.werkplek.functie"), t("sjabloon.werkplek.email")] }, { cells: ["", "", ""] }, { cells: ["", "", ""] }],
                  },
                },
              ],
            },
          ],
        },
      ];
    case "tips":
      return [
        h(2, t("sjabloon.tips.dagelijksPlannen")),
        bullet(t("sjabloon.tips.zetElkeOchtendOf")),
        bullet(t("sjabloon.tips.houdTakenKleinEn")),
        bullet(t("sjabloon.tips.krijgJeEenTaak")),
        h(2, t("sjabloon.tips.wekelijksPlannen")),
        bullet(t("sjabloon.tips.kijkAanHetBegin")),
        bullet(t("sjabloon.tips.verdeelGrotereTakenOver")),
        h(2, t("sjabloon.tips.prioriteren")),
        bullet(t("sjabloon.tips.watHeeftEenHarde")),
        bullet(t("sjabloon.tips.twijfelJeWatVoorgaat")),
        h(2, t("sjabloon.tips.gebruikTweePlekkenNiet")),
        p(t("sjabloon.tips.notitiesTakenVoorJe")),
        h(2, t("sjabloon.tips.notitiesMaken")),
        bullet(t("sjabloon.tips.maakDeTitelLogisch")),
        bullet(t("sjabloon.tips.typVoorEenMenu")),
        bullet(t("sjabloon.tips.schrijfZoDatJe")),
        callout(t("sjabloon.tips.wachtwoordenEnInloggegevensHoren")),
      ];
    case "logboek":
      return [
        p(t("sjabloon.logboek.watHebJeVandaag")),
        ...logbookDay(),
      ];
    case "notulen":
      return [
        p(tekst(t("sjabloon.notulen.datum"), { bold: true }), new Date().toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric", timeZone: TZ })),
        p(tekst(t("sjabloon.notulen.aanwezig"), { bold: true }), t("sjabloon.notulen.typNamen")),
        p(tekst(t("sjabloon.notulen.doel"), { bold: true })),
        h(2, t("sjabloon.notulen.agenda")),
        num(""),
        h(2, t("sjabloon.notulen.besproken")),
        bullet(""),
        h(2, t("sjabloon.notulen.besluiten")),
        bullet(""),
        h(2, t("sjabloon.notulen.actiepunten")),
        check(t("sjabloon.notulen.wieWatWanneer")),
      ];
    case "contentplanning":
      return [
        h(2, t("sjabloon.contentplanning.doel")),
        p(""),
        h(2, t("sjabloon.contentplanning.themas")),
        bullet(""),
        h(2, t("sjabloon.contentplanning.draaidagen")),
        {
          type: "table",
          content: { type: "tableContent", headerRows: 1, rows: [{ cells: [t("sjabloon.contentplanning.datum"), t("sjabloon.contentplanning.watFilmen")] }, { cells: ["", ""] }, { cells: ["", ""] }] },
        },
        h(2, t("sjabloon.contentplanning.watPostenWePer")),
        {
          type: "table",
          content: { type: "tableContent", headerRows: 1, rows: [{ cells: [t("sjabloon.contentplanning.week"), t("sjabloon.contentplanning.posts")] }, { cells: ["", ""] }, { cells: ["", ""] }] },
        },
        h(2, t("sjabloon.contentplanning.extraInspiratie")),
        bullet(""),
      ];
    case "dashboard":
      // Drie grafieken naast en onder elkaar; klik op het tandwieltje om een database te kiezen.
      return [
        p(tekst(t("sjabloon.dashboard.kiesBijElkeGrafiek"), { italic: true })),
        {
          type: "columnList",
          children: [
            { type: "column", children: [{ type: "chart", props: { kind: "number", title: t("sjabloon.dashboard.openTaken"), onlyOpen: true } }] },
            { type: "column", children: [{ type: "chart", props: { kind: "donut", title: t("sjabloon.dashboard.perStatus") } }] },
          ],
        },
        { type: "chart", props: { kind: "bar", title: t("sjabloon.dashboard.werkPerPersoon"), onlyOpen: true } },
      ] as B[];
    case "idee":
      return [
        h(2, t("sjabloon.idee.hetIdeeInEen")),
        p(""),
        h(2, t("sjabloon.idee.waarom")),
        p(t("sjabloon.idee.waaromUitleg")),
        h(2, t("sjabloon.idee.uitwerking")),
        bullet(""),
        h(2, t("sjabloon.idee.inspiratieEnLinks")),
        p(t("sjabloon.idee.plakHierLinksEn")),
        h(2, t("sjabloon.idee.volgendeStappen")),
        check(""),
      ];
    case "welcome":
    default:
      return [
        p(t("sjabloon.welcome.ditIsJeEigen")),
        h(2, t("sjabloon.welcome.zoWerkJeHier")),
        bullet(tekst(t("sjabloon.welcome.typSchuineStreep"), { bold: true }), t("sjabloon.welcome.voorEenMenuMet")),
        bullet(tekst(t("sjabloon.welcome.typAt"), { bold: true }), t("sjabloon.welcome.omNaarEenPagina")),
        bullet(tekst(t("sjabloon.welcome.sneltoetsen"), { bold: true }), t("sjabloon.welcome.sneltoetsenUitleg")),
        bullet(tekst(t("sjabloon.welcome.slepen"), { bold: true }), t("sjabloon.welcome.pakEenBlokVast")),
        bullet(tekst(t("sjabloon.welcome.afbeeldingen"), { bold: true }), t("sjabloon.welcome.sleepOfPlakZe")),
        bullet(tekst(t("sjabloon.welcome.opslaan"), { bold: true }), t("sjabloon.welcome.gaatVanzelf")),
        h(2, t("sjabloon.welcome.probeerHetMeteen")),
        check(t("sjabloon.welcome.zetInNotitiesTaken")),
        check(t("sjabloon.welcome.maakLinksMetEen")),
        check(t("sjabloon.welcome.zoekIetsTerugMet")),
        toggle(t("sjabloon.welcome.goedOmTeWeten"), [
          p(t("sjabloon.welcome.jePriveRuimteIs")),
        ]),
      ];
  }
}
