/**
 * Hubsjablonen (plan 4.9): een pagina met een of meer borden, automatiseringen en een formulier, als één geheel.
 * Ook de galerij bij *Nieuw bord* gebruikt ze: daar kies je het hele geheel of alleen het eerste bord.
 *
 * Pure functies, zonder database of React. Aanmaken gebeurt in src/lib/hubs.ts.
 */
import { newId, type Color, type DbSchema, type Property, type View } from "./db-model";

export const HUB_TEMPLATES = ["campagne", "contentplanning", "influencers", "fotoshoot", "productlancering", "project"] as const;
export type HubTemplateId = (typeof HUB_TEMPLATES)[number];

type ColumnType = "text" | "number" | "select" | "multiSelect" | "date" | "person" | "url" | "email" | "checkbox" | "files";

interface ColumnDef {
  name: string;
  type: ColumnType;
  options?: [string, Color][];
  numberFormat?: "euro";
  numberUnit?: string;
}

interface BoardDef {
  title: string;
  /** Groepen van boven naar beneden. */
  groups: [string, Color][];
  /** Naam van de datumkolom (standaard Deadline). */
  dateName?: string;
  columns: ColumnDef[];
  /** Een formulier op dit bord: elke inzending wordt een item in de eerste groep. */
  form?: { name: string; title: string; description: string; thanks: string; questions: { column: string; label?: string; required?: boolean }[] };
  /** Recepten (src/lib/automation-recipes.ts) die meteen aan gaan. */
  recipes: string[];
  /**
   * Waterval (fase 2b): kolommen Wacht op, Wachttijd en Mijlpaal, alleen werkdagen, en een tijdlijn als eerste
   * weergave na de hoofdtabel.
   */
  waterfall?: boolean;
}

export interface HubDef {
  id: HubTemplateId;
  name: string;
  icon: string;
  /** Eén zin voor de galerij. */
  description: string;
  /** Eerste alinea op de hubpagina. */
  intro: string;
  boards: BoardDef[];
}

const KANALEN: [string, Color][] = [["Webshop", "green"], ["Bol.com", "blue"], ["Amazon", "orange"], ["Nieuwsbrief", "purple"], ["Social", "pink"]];
const PLATFORMS: [string, Color][] = [["Instagram", "pink"], ["TikTok", "gray"], ["Facebook", "blue"], ["Pinterest", "red"], ["YouTube", "red"]];

export const HUB_DEFS: Record<HubTemplateId, HubDef> = {
  campagne: {
    id: "campagne",
    name: "Campagne",
    icon: "📣",
    description: "Een campagne van idee tot live: planning per kanaal, budget, en een formulier voor aanvragen.",
    intro: "Alles voor deze campagne op één plek: de planning, de aanvragen en wat er deze week moet gebeuren.",
    boards: [
      {
        title: "Campagneplanning",
        groups: [["Voorbereiden", "blue"], ["Live", "pink"], ["Afgerond", "green"]],
        columns: [
          { name: "Kanalen", type: "multiSelect", options: KANALEN },
          { name: "Looptijd", type: "date" },
          { name: "Budget", type: "number", numberFormat: "euro" },
          { name: "Briefing", type: "files" },
        ],
        recipes: ["herinnering-dag-ervoor", "vastgelopen-melden", "toegewezen-todo"],
      },
      {
        title: "Campagne-aanvragen",
        groups: [["Nieuw", "yellow"], ["Opgepakt", "blue"], ["Afgewezen", "gray"]],
        dateName: "Gewenste start",
        columns: [
          { name: "Kanalen", type: "multiSelect", options: KANALEN },
          { name: "Toelichting", type: "text" },
        ],
        form: {
          name: "Aanvraagformulier",
          title: "Campagne aanvragen",
          description: "Wil je dat we iets onder de aandacht brengen? Vertel wat, waar en wanneer.",
          thanks: "Bedankt! We kijken ernaar en laten het je weten.",
          questions: [{ column: "title", label: "Wat wil je promoten?", required: true }, { column: "Kanalen" }, { column: "Gewenste start" }, { column: "Toelichting" }],
        },
        recipes: ["formulier-melden", "maker-eigenaar"],
      },
    ],
  },
  contentplanning: {
    id: "contentplanning",
    name: "Contentplanning",
    icon: "🗓️",
    description: "Posts, reels en video's per platform, met een kalender en een formulier voor ideeën.",
    intro: "De contentplanning: wat er wanneer online gaat, op welk platform, en wie eraan werkt.",
    boards: [
      {
        title: "Contentplanning",
        groups: [["Ideeën", "yellow"], ["Deze week", "blue"], ["Volgende week", "purple"], ["Later", "gray"]],
        dateName: "Publicatiedatum",
        columns: [
          { name: "Platform", type: "multiSelect", options: PLATFORMS },
          { name: "Type", type: "select", options: [["Post", "gray"], ["Reel", "pink"], ["Story", "orange"], ["Video", "blue"], ["Blog", "green"]] },
          { name: "Link", type: "url" },
          { name: "Beeld", type: "files" },
        ],
        form: {
          name: "Ideeënformulier",
          title: "Contentidee insturen",
          description: "Een idee voor een post, reel of video? Zet het hier neer.",
          thanks: "Dank je! Je idee staat bij Ideeën.",
          questions: [{ column: "title", label: "Wat is je idee?", required: true }, { column: "Platform" }, { column: "Type" }],
        },
        recipes: ["herinnering-dag-ervoor", "toegewezen-todo", "formulier-melden"],
      },
    ],
  },
  influencers: {
    id: "influencers",
    name: "Influencers",
    icon: "🤝",
    description: "Samenwerkingen met influencers bijhouden: van benaderen tot content binnen.",
    intro: "Onze samenwerkingen met influencers: wie we benaderen, wat er loopt en wat er nog binnen moet komen.",
    boards: [
      {
        title: "Influencers",
        groups: [["Benaderen", "gray"], ["In gesprek", "yellow"], ["Lopende samenwerkingen", "blue"], ["Afgerond", "green"]],
        dateName: "Content verwacht",
        columns: [
          { name: "Platform", type: "multiSelect", options: PLATFORMS },
          { name: "Volgers", type: "number" },
          { name: "Product", type: "text" },
          { name: "Contact", type: "email" },
          { name: "Content", type: "files" },
        ],
        form: {
          name: "Voordrachtformulier",
          title: "Influencer voordragen",
          description: "Ken je iemand die goed bij ons past? Laat het weten.",
          thanks: "Bedankt voor de tip!",
          questions: [{ column: "title", label: "Naam of account", required: true }, { column: "Platform" }, { column: "Volgers" }],
        },
        recipes: ["verlopen-mailen", "toegewezen-todo", "formulier-melden"],
      },
    ],
  },
  fotoshoot: {
    id: "fotoshoot",
    name: "Fotoshoot",
    icon: "📸",
    description: "Een shoot voorbereiden: planning, shotlist per product en een formulier om shots aan te vragen.",
    intro: "Alles voor de fotoshoot: wat er geregeld moet worden en welke foto's we nodig hebben.",
    boards: [
      {
        title: "Shootplanning",
        groups: [["Voorbereiding", "blue"], ["Shootdag", "orange"], ["Nabewerking", "purple"]],
        columns: [
          { name: "Locatie", type: "text" },
          { name: "Benodigdheden", type: "text" },
        ],
        recipes: ["herinnering-dag-ervoor", "vastgelopen-melden"],
      },
      {
        title: "Shotlist",
        groups: [["Must-have", "red"], ["Nice-to-have", "gray"]],
        dateName: "Nodig voor",
        columns: [
          { name: "Product", type: "text" },
          { name: "Soort foto", type: "select", options: [["Sfeer", "pink"], ["Product", "blue"], ["Detail", "orange"], ["Video", "purple"]] },
          { name: "Foto's", type: "files" },
        ],
        form: {
          name: "Shot aanvragen",
          title: "Shot aanvragen",
          description: "Heb je een foto nodig van de shoot? Zet hem op de shotlist.",
          thanks: "Staat erop! We laten weten wanneer hij klaar is.",
          questions: [{ column: "title", label: "Welke foto?", required: true }, { column: "Product" }, { column: "Soort foto" }, { column: "Nodig voor" }],
        },
        recipes: ["formulier-melden"],
      },
    ],
  },
  productlancering: {
    id: "productlancering",
    name: "Productlancering",
    icon: "🚀",
    description: "Een nieuw product lanceren: voorbereiding, lanceerweek en opvolging per kanaal.",
    intro: "Alles voor de lancering: wat er klaar moet zijn, wie wat doet en hoe het daarna gaat.",
    boards: [
      {
        title: "Lancering",
        groups: [["Voorbereiding", "blue"], ["Lanceerweek", "orange"], ["Na de lancering", "green"]],
        columns: [
          { name: "Kanalen", type: "multiSelect", options: KANALEN },
          { name: "Prioriteit", type: "select", options: [["Hoog", "red"], ["Middel", "yellow"], ["Laag", "gray"]] },
          { name: "Bestanden", type: "files" },
        ],
        form: {
          name: "Taak aanmelden",
          title: "Iets voor de lancering aanmelden",
          description: "Moet er nog iets gebeuren voor de lancering? Meld het hier.",
          thanks: "Dank je! Het staat bij Voorbereiding.",
          questions: [{ column: "title", label: "Wat moet er gebeuren?", required: true }, { column: "Kanalen" }, { column: "Deadline" }],
        },
        recipes: ["herinnering-dag-ervoor", "vastgelopen-melden", "toegewezen-todo", "weekplanning"],
      },
    ],
  },
  project: {
    id: "project",
    name: "Project (waterval)",
    icon: "🧭",
    description: "Een project in fases met afhankelijkheden, mijlpalen, werkdagen, het kritieke pad en een basislijn.",
    intro:
      "De planning van dit project als waterval. Zet in Wacht op wat eerst klaar moet zijn, vink mijlpalen aan, en leg bij de start een basislijn vast (Tijdlijn › Planning). Dan zie je later precies wat er uitloopt.",
    boards: [
      {
        title: "Projectplanning",
        groups: [["Fase 1: Ontwerp", "blue"], ["Fase 2: Ontwikkeling", "purple"], ["Fase 3: Productie", "orange"], ["Fase 4: Lancering", "green"]],
        dateName: "Periode",
        columns: [
          { name: "Voortgang", type: "number", numberUnit: "%" },
          { name: "Documenten", type: "files" },
        ],
        recipes: ["wachten-klaar", "vastgelopen-melden", "herinnering-dag-ervoor"],
        waterfall: true,
      },
    ],
  },
};

const option = (name: string, color: Color) => ({ id: newId("o"), name, color });

/**
 * Het schema van een bord uit een sjabloon, gebouwd op een gewoon nieuw bord (Groep, Eigenaar, Status, Deadline):
 * de groepen, de extra kolommen, een kanban per status, een kalender op de datum en eventueel een formulier.
 */
export function hubBoardSchema(base: DbSchema, def: BoardDef, databaseId?: string): DbSchema {
  const groupId = base.board?.groupProperty;
  const group = base.properties.find((p) => p.id === groupId);
  const status = base.properties.find((p) => p.type === "status");
  const date = base.properties.find((p) => p.type === "date");
  const owner = base.properties.find((p) => p.type === "person");
  if (!group || !status || !date || !owner) throw new Error("Het basisbord mist Groep, Status, Deadline of Eigenaar.");

  const groupOptions = def.groups.map(([name, color]) => option(name, color));
  const extra: Property[] = def.columns.map((c) => ({
    id: newId("p"),
    name: c.name,
    type: c.type,
    ...(c.options ? { options: c.options.map(([n, col]) => option(n, col)) } : {}),
    ...(c.numberFormat ? { numberFormat: c.numberFormat } : {}),
    ...(c.numberUnit ? { numberUnit: c.numberUnit } : {}),
  }));
  const plan: Property[] =
    def.waterfall && databaseId
      ? [
          { id: newId("p"), name: "Wacht op", type: "relation", relation: { databaseId }, dependsOn: true },
          { id: newId("p"), name: "Wachttijd", type: "number", numberUnit: "werkdagen" },
          { id: newId("p"), name: "Mijlpaal", type: "checkbox" },
        ]
      : [];
  extra.push(...plan);
  const properties: Property[] = [
    { ...group, options: groupOptions },
    owner,
    status,
    { ...date, name: def.dateName ?? date.name },
    ...extra,
    ...base.properties.filter((p) => ![group.id, owner.id, status.id, date.id].includes(p.id)),
  ];
  const byName = new Map(properties.map((p) => [p.name, p.id]));
  const main = base.views[0];
  const views: View[] = [
    { ...main, visible: [owner.id, status.id, date.id, ...extra.map((p) => p.id)] },
    ...(plan.length ? [{ id: newId("v"), name: "Waterval", type: "timeline" as const, dateProperty: date.id, timelineScale: "week" as const, groupBy: group.id, filters: [], sorts: [] }] : []),
    { id: newId("v"), name: "Kanban", type: "board", groupBy: status.id, filters: [], sorts: [] },
    { id: newId("v"), name: "Kalender", type: "calendar", dateProperty: date.id, calendarRange: "month", showWeekends: false, filters: [], sorts: [] },
  ];
  if (def.form) {
    views.push({
      id: newId("v"),
      name: def.form.name,
      type: "form",
      filters: [],
      sorts: [],
      form: {
        title: def.form.title,
        description: def.form.description,
        thanks: def.form.thanks,
        audience: "members",
        questions: def.form.questions.map((q) => ({
          property: q.column === "title" ? "title" : byName.get(q.column)!,
          ...(q.label ? { label: q.label } : {}),
          required: q.required ?? false,
        })),
      },
    });
  }
  return {
    ...base,
    properties,
    views,
    ...(plan.length ? { schedule: { workdays: true, lagProperty: plan[1].id, milestoneProperty: plan[2].id } } : {}),
  };
}

/** Het formulier van een bord uit een sjabloon (voor de link op de hubpagina). */
export function formViewOf(schema: DbSchema) {
  return schema.views.find((v) => v.type === "form") ?? null;
}

type Block = Record<string, unknown>;
const text = (s: string, styles: Record<string, boolean> = {}) => ({ type: "text", text: s, styles });

/**
 * De inhoud van de hubpagina: een inleiding, de deadlines van deze week over alle borden, de stand per statusgroep,
 * de formulieren en elk bord. Blokken in de vorm van BlockNote (zoals src/components/editor/templates.ts).
 */
export function hubPageBlocks(def: HubDef, boards: { id: string; title: string; formViewId: string | null; formTitle: string | null }[]): Block[] {
  const ids = JSON.stringify(boards.map((b) => b.id));
  const forms = boards.filter((b) => b.formViewId);
  return [
    { type: "paragraph", content: [text(def.intro)] },
    {
      type: "columnList",
      children: [
        {
          type: "column",
          props: { width: 1 },
          children: [{ type: "work", props: { kind: "deadlines", title: "Deadlines deze week", boards: ids, people: "[]", overdue: true, limit: 8 } }],
        },
        {
          type: "column",
          props: { width: 1 },
          children: [{ type: "chart", props: { databaseId: boards[0].id, title: "Stand van zaken", kind: "donut", groupBy: "@statusGroup", metric: "count", onlyOpen: false, boards: ids, split: false, measure: "open", weeks: 12 } }],
        },
      ],
    },
    ...(forms.length
      ? [
          { type: "heading", props: { level: 2 }, content: forms.length === 1 ? "Formulier" : "Formulieren" },
          ...forms.map((b) => ({
            type: "bulletListItem",
            content: [{ type: "link", href: `/formulier/${b.id}/${b.formViewId}`, content: [text(b.formTitle ?? b.title)] }, text(` (komt binnen op ${b.title})`)],
          })),
        ]
      : []),
    ...boards.flatMap((b) => [
      { type: "heading", props: { level: 2 }, content: b.title },
      { type: "database", props: { databaseId: b.id, viewId: "" } },
    ]),
  ];
}
