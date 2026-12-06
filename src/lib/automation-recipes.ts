/**
 * Recepten voor automatiseringen (plan 4.7): kant-en-klare regels die je met één klik aanzet. Eén lijst voor het
 * bord (Automatiseringen › Recepten), de galerij voor de hele werkplek (/automatiseringen) en de API en MCP
 * (list_automation_recipes, add_automation_recipe).
 *
 * Een recept past zich aan het bord aan: het kiest de statuskolom, de personenkolom, de datumkolom en de groepen van
 * dat bord. Past een recept niet (geen datumkolom, geen subitems, geen kolom Wacht op), dan staat het er niet bij.
 * Recepten met een link (Teams, webhook) gaan niet met één klik: die open je in de bouwer om de link in te vullen.
 * Pure functies, zonder database of React.
 */
import { dependencyProperty, type DbSchema, type Property } from "./db-model";
import { automationInput, type AutomationInput, type Recipients } from "./automation-model";

export const RECIPE_CATEGORIES = ["opvolgen", "herinneren", "samenwerken", "subitems", "opruimen", "koppelingen"] as const;
export type RecipeCategory = (typeof RECIPE_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<RecipeCategory, string> = {
  opvolgen: "Opvolgen",
  herinneren: "Herinneren en deadlines",
  samenwerken: "Samenwerken",
  subitems: "Subitems en afhankelijkheden",
  opruimen: "Opruimen en afronden",
  koppelingen: "Outlook, Teams en andere apps",
};

export interface RecipeContext {
  boardId: string;
  /** Wie het recept aanzet (voor "stuur mij een melding"). */
  me: string;
}

interface RecipeDef {
  id: string;
  category: RecipeCategory;
  /** Zonder kolomnamen, voor de galerij zonder gekozen bord. */
  generic: string;
  /** Er moet nog iets ingevuld worden (een link): niet met één klik aan te zetten. */
  needsInput?: boolean;
  build: (schema: DbSchema, ctx: RecipeContext) => { title: string; draft: Draft } | null;
}

type Draft = Omit<AutomationInput, "enabled" | "conditions"> & Partial<Pick<AutomationInput, "conditions">>;

export interface Recipe {
  id: string;
  category: RecipeCategory;
  title: string;
  needsInput: boolean;
  draft: AutomationInput;
}

const firstOf = (schema: DbSchema, type: Property["type"], level: "item" | "subitem" = "item") =>
  schema.properties.find((p) => p.type === type && p.id !== schema.board?.groupProperty && (level === "subitem" ? p.level === "subitem" : p.level !== "subitem"));

function parts(schema: DbSchema) {
  const status = firstOf(schema, "status");
  const person = firstOf(schema, "person");
  const date = firstOf(schema, "date");
  const groups = schema.properties.find((p) => p.id === schema.board?.groupProperty)?.options?.filter((o) => !o.archive) ?? [];
  const done = status?.options?.find((o) => o.group === "done");
  const doing = status?.options?.find((o) => o.group === "doing" && !/vast|stuck|geblokkeerd/i.test(o.name));
  const stuck = status?.options?.find((o) => /vast|stuck|geblokkeerd/i.test(o.name));
  const toPeople: Recipients = { users: [], columns: person ? [person.id] : [], creator: !person };
  const sub = {
    status: firstOf(schema, "status", "subitem"),
    date: firstOf(schema, "date", "subitem"),
    person: firstOf(schema, "person", "subitem"),
  };
  const hasSubitems = schema.properties.some((p) => p.type === "relation" && p.subitems);
  return { status, person, date, groups, done, doing, stuck, toPeople, sub, subDone: sub.status?.options?.find((o) => o.group === "done"), hasSubitems };
}

const DEFS: RecipeDef[] = [
  // --- Opvolgen ---
  {
    id: "vastgelopen-melden",
    category: "opvolgen",
    generic: "Als de status op Vastgelopen komt, stuur de eigenaar een melding",
    build: (s) => {
      const { status, stuck, toPeople } = parts(s);
      if (!status || !stuck) return null;
      return { title: `Als ${status.name} verandert naar ${stuck.name}, stuur een melding`, draft: { name: "Vastgelopen melden", trigger: { type: "columnChanged", column: status.id, to: stuck.id }, actions: [{ type: "notify", to: toPeople, message: "{item} is vastgelopen. Kun jij even kijken?" }] } };
    },
  },
  {
    id: "update-in-de-maak",
    category: "opvolgen",
    generic: "Als er een update bij een nog niet gestart item komt, zet het op In de maak",
    build: (s) => {
      const { status, doing } = parts(s);
      if (!status || !doing) return null;
      return {
        title: `Als er een update bij komt en het item nog niet gestart is, zet ${status.name} op ${doing.name}`,
        draft: { name: "Update = aan de slag", trigger: { type: "updateAdded" }, conditions: [{ property: status.id, op: "inGroup", value: "todo" }], actions: [{ type: "setValue", column: status.id, value: doing.id }] },
      };
    },
  },
  {
    id: "weekplanning",
    category: "opvolgen",
    generic: "Elke maandag om 9:00 een item Weekplanning in de eerste groep",
    build: (s) => {
      const { groups } = parts(s);
      if (!groups[0]) return null;
      return { title: `Elke maandag om 9:00, maak een item "Weekplanning" in ${groups[0].name}`, draft: { name: "Weekplanning", trigger: { type: "recurring", every: "week", weekday: 1, time: "09:00" }, actions: [{ type: "createItem", group: groups[0].id, name: "Weekplanning {datum}" }] } };
    },
  },
  // --- Herinneren ---
  {
    id: "herinnering-dag-ervoor",
    category: "herinneren",
    generic: "Een dag vóór de deadline om 9:00 een herinnering aan de eigenaar",
    build: (s) => {
      const { date, toPeople } = parts(s);
      if (!date) return null;
      return { title: `Een dag vóór de datum in ${date.name}, stuur om 9:00 een herinnering`, draft: { name: "Herinnering", trigger: { type: "dateArrives", column: date.id, offsetDays: -1, time: "09:00" }, actions: [{ type: "notify", to: toPeople, message: "Morgen: {item}" }] } };
    },
  },
  {
    id: "verlopen-mailen",
    category: "herinneren",
    generic: "Als de deadline voorbij is en het item niet klaar is, mail de eigenaar",
    build: (s) => {
      const { date, status, done, toPeople } = parts(s);
      if (!date || !status || !done) return null;
      return {
        title: `Als de datum in ${date.name} voorbij is en het item niet klaar is, mail de eigenaar`,
        draft: {
          name: "Verlopen",
          trigger: { type: "dateArrives", column: date.id, offsetDays: 1, time: "09:00" },
          conditions: [{ property: status.id, op: "notDone" }],
          actions: [{ type: "email", to: toPeople, subject: "Verlopen: {item}", message: `De datum van {item} op het bord {bord} is voorbij, en het staat nog op {kolom:${status.name}}.` }],
        },
      };
    },
  },
  {
    id: "vandaag-te-doen",
    category: "herinneren",
    generic: "Elke werkdag om 8:30 een melding voor wat vandaag moet",
    build: (s) => {
      const { date, status, done, toPeople } = parts(s);
      if (!date || !status || !done) return null;
      return {
        title: "Elke werkdag om 8:30: items die vandaag moeten en niet klaar zijn, krijgen een melding",
        draft: { name: "Vandaag te doen", trigger: { type: "recurring", every: "weekday", time: "08:30", perItem: true }, conditions: [{ property: date.id, op: "today" }, { property: status.id, op: "notDone" }], actions: [{ type: "notify", to: toPeople, message: "Vandaag: {item}" }] },
      };
    },
  },
  // --- Samenwerken ---
  {
    id: "maker-eigenaar",
    category: "samenwerken",
    generic: "Wie een item maakt, wordt eigenaar",
    build: (s) => {
      const { person } = parts(s);
      if (!person) return null;
      return { title: `Als een item gemaakt wordt, maak de maker ${person.name}`, draft: { name: "Maker wordt eigenaar", trigger: { type: "itemCreated" }, actions: [{ type: "assign", column: person.id, who: "creator", mode: "add" }] } };
    },
  },
  {
    id: "toegewezen-mailen",
    category: "samenwerken",
    generic: "Wie wordt toegewezen, krijgt een e-mail",
    build: (s) => {
      const { person } = parts(s);
      if (!person) return null;
      return { title: `Als iemand wordt toegewezen bij ${person.name}, stuur een e-mail`, draft: { name: "Toegewezen mailen", trigger: { type: "personAssigned", column: person.id }, actions: [{ type: "email", to: { users: [], columns: [person.id] }, subject: "Je staat bij {item}", message: "{wie} zette je bij {item} op het bord {bord}." }] } };
    },
  },
  {
    id: "toegewezen-todo",
    category: "samenwerken",
    generic: "Wie wordt toegewezen, krijgt een to-do op de deadline",
    build: (s) => {
      const { person, date } = parts(s);
      if (!person) return null;
      return {
        title: `Als iemand wordt toegewezen bij ${person.name}, maak een to-do${date ? ` op ${date.name}` : ""}`,
        draft: { name: "Toegewezen: to-do", trigger: { type: "personAssigned", column: person.id }, actions: [{ type: "todo", to: { users: [], columns: [person.id] }, title: "{item}", dateColumn: date?.id ?? null, days: null }] },
      };
    },
  },
  {
    id: "formulier-melden",
    category: "samenwerken",
    generic: "Als er een formulier binnenkomt, krijg jij een melding",
    build: (s, ctx) => {
      if (!s.views.some((v) => v.type === "form")) return null;
      return { title: "Als er een formulier binnenkomt, stuur mij een melding", draft: { name: "Nieuwe aanvraag", trigger: { type: "formSubmitted" }, actions: [{ type: "notify", to: { users: [ctx.me], columns: [] }, message: "Nieuwe aanvraag: {item}" }] } };
    },
  },
  // --- Subitems en afhankelijkheden ---
  {
    id: "subitems-klaar",
    category: "subitems",
    generic: "Als alle subitems klaar zijn, zet het item op klaar",
    build: (s) => {
      const { hasSubitems, status } = parts(s);
      if (!hasSubitems || !status) return null;
      return { title: "Als alle subitems klaar zijn, zet het item op klaar", draft: { name: "Subitems klaar", trigger: { type: "subitemsDone" }, actions: [{ type: "complete" }] } };
    },
  },
  {
    id: "subitem-klaar-update",
    category: "subitems",
    generic: "Als een subitem klaar is, schrijf een update op het hoofditem",
    build: (s) => {
      const { sub, subDone } = parts(s);
      if (!sub.status || !subDone) return null;
      return {
        title: `Als een subitem op ${subDone.name} komt, schrijf een update op het hoofditem`,
        draft: { name: "Subitem klaar", level: "subitem", trigger: { type: "columnChanged", column: sub.status.id, to: subDone.id }, actions: [{ type: "addUpdate", text: "Subitem {item} is klaar ({wie}).", on: "parent" }] },
      };
    },
  },
  {
    id: "subitem-te-laat",
    category: "subitems",
    generic: "Elke werkdag een melding voor subitems die te laat zijn",
    build: (s) => {
      const { sub, status } = parts(s);
      if (!sub.status || !sub.date || !status) return null;
      return {
        title: `Elke werkdag om 9:00: subitems waarvan ${sub.date.name} voorbij is terwijl het hoofditem nog loopt, krijgen een melding`,
        draft: {
          name: "Subitem te laat",
          level: "subitem",
          trigger: { type: "recurring", every: "weekday", time: "09:00", perItem: true },
          conditions: [{ property: sub.date.id, op: "overdue" }, { property: sub.status.id, op: "notDone" }, { property: status.id, op: "notDone", on: "parent" }],
          actions: [{ type: "notify", to: { users: [], columns: sub.person ? [sub.person.id] : [], creator: !sub.person }, message: `{item} is te laat ({kolom:${sub.date.name}}).` }],
        },
      };
    },
  },
  {
    id: "wachten-klaar",
    category: "subitems",
    generic: "Als alles waar een item op wacht klaar is, krijgt de eigenaar een melding",
    build: (s, ctx) => {
      const { toPeople } = parts(s);
      if (!dependencyProperty(s, ctx.boardId)) return null;
      return { title: "Als alles waar een item op wacht klaar is, stuur de eigenaar een melding", draft: { name: "Je kunt beginnen", trigger: { type: "dependencyDone" }, actions: [{ type: "notify", to: toPeople, message: "Alles waar {item} op wacht is klaar: je kunt beginnen." }] } };
    },
  },
  // --- Opruimen en afronden ---
  {
    id: "klaar-opruimen",
    category: "opruimen",
    generic: "Als de status op klaar komt, verplaats het item naar de laatste groep",
    build: (s) => {
      const { status, done, groups } = parts(s);
      const last = groups.at(-1);
      if (!status || !done || !last || groups.length < 2) return null;
      return { title: `Als ${status.name} verandert naar ${done.name}, verplaats het item naar ${last.name}`, draft: { name: "Klaar opruimen", trigger: { type: "columnChanged", column: status.id, to: done.id }, actions: [{ type: "moveToGroup", group: last.id }] } };
    },
  },
  {
    id: "klaar-archiveren",
    category: "opruimen",
    generic: "Elke maandag gaat wat klaar is naar het archief",
    build: (s) => {
      const { status, done } = parts(s);
      if (!status || !done) return null;
      return {
        title: `Elke maandag om 7:00: items die op ${done.name} staan, gaan naar het archief`,
        draft: { name: "Klaar archiveren", trigger: { type: "recurring", every: "week", weekday: 1, time: "07:00", perItem: true }, conditions: [{ property: status.id, op: "done" }], actions: [{ type: "archive" }] },
      };
    },
  },
  {
    id: "knop-afronden",
    category: "opruimen",
    generic: "Een knop Afronden: status op klaar en een update",
    build: (s) => {
      const { status, done } = parts(s);
      if (!status || !done) return null;
      return { title: `Knop "Afronden": zet ${status.name} op ${done.name} en schrijf een update`, draft: { name: "Afronden", trigger: { type: "button", label: "Afronden" }, actions: [{ type: "complete" }, { type: "addUpdate", text: "Afgerond door {wie}." }] } };
    },
  },
  {
    id: "verwijderd-melden",
    category: "opruimen",
    generic: "Als een item verwijderd wordt, krijgt de maker een melding",
    build: () => ({ title: "Als een item verwijderd wordt, meld het aan de maker", draft: { name: "Verwijderd melden", trigger: { type: "itemDeleted" }, actions: [{ type: "notify", to: { users: [], columns: [], creator: true }, message: "{wie} verwijderde {item} van {bord}." }] } }),
  },
  // --- Koppelingen ---
  {
    id: "toegewezen-uitnodiging",
    category: "koppelingen",
    generic: "Wie wordt toegewezen, krijgt een uitnodiging in Outlook op de datum",
    build: (s) => {
      const { person, date } = parts(s);
      if (!person || !date) return null;
      return {
        title: `Als iemand wordt toegewezen bij ${person.name}, stuur een uitnodiging voor Outlook op ${date.name}`,
        draft: { name: "In de agenda", trigger: { type: "personAssigned", column: person.id }, actions: [{ type: "meeting", to: { users: [], columns: [person.id] }, dateColumn: date.id, title: "{item}", minutes: 30, message: "{item} op het bord {bord}." }] },
      };
    },
  },
  {
    id: "klaar-teams",
    category: "koppelingen",
    generic: "Als een item klaar is, een bericht in een Teams-kanaal",
    needsInput: true,
    build: (s) => {
      const { status, done } = parts(s);
      if (!status || !done) return null;
      return { title: `Als ${status.name} verandert naar ${done.name}, stuur een bericht naar Teams`, draft: { name: "Klaar in Teams", trigger: { type: "columnChanged", column: status.id, to: done.id }, actions: [{ type: "teams", url: "", channel: "", message: "{item} op het bord {bord} is klaar ({wie})." }] } };
    },
  },
  {
    id: "nieuw-webhook",
    category: "koppelingen",
    generic: "Elk nieuw item naar een webhook (Power Automate, Zapier, Make)",
    needsInput: true,
    build: () => ({ title: "Als een item gemaakt wordt, roep een webhook aan", draft: { name: "Nieuw item naar webhook", trigger: { type: "itemCreated" }, actions: [{ type: "webhook", url: "", secret: "", message: "Nieuw item: {item}" }] } }),
  },
];

/** Alle recepten, zonder bord (voor de galerij en de API). */
export const RECIPE_CATALOG = DEFS.map((d) => ({ id: d.id, category: d.category, title: d.generic, needsInput: Boolean(d.needsInput) }));

/** De recepten die op dit bord passen, met de kolommen en groepen van het bord ingevuld. */
export function recipesFor(schema: DbSchema, ctx: RecipeContext): Recipe[] {
  if (!schema.board) return [];
  const out: Recipe[] = [];
  for (const d of DEFS) {
    const r = d.build(schema, ctx);
    if (r) out.push({ id: d.id, category: d.category, title: r.title, needsInput: Boolean(d.needsInput), draft: { enabled: true, conditions: [], ...r.draft } });
  }
  return out;
}

/** Hetzelfde werk (trigger, voorwaarden, acties, niveau), los van naam en aan/uit: om dubbele recepten te zien. */
export function recipeSignature(raw: Pick<AutomationInput, "trigger" | "conditions" | "actions" | "level">): string {
  // Eerst zoals het opgeslagen wordt (met de standaardwaarden), zodat een recept en een opgeslagen automatisering gelijk zijn.
  const parsed = automationInput.safeParse({ ...raw, name: "", enabled: true });
  const a = parsed.success ? parsed.data : raw;
  const sort = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(sort) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== null && x !== "").sort(([x], [y]) => x.localeCompare(y)).map(([k, x]) => [k, sort(x)])) : v;
  return JSON.stringify(sort({ level: a.level === "subitem" ? "subitem" : "item", trigger: a.trigger, conditions: a.conditions, actions: a.actions }));
}
