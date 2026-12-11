/**
 * Automatiseringen op borden, zoals in Monday: "Als <trigger>, en alleen als <voorwaarden>, dan <acties>".
 * Pure functies en schema's zonder database of React, zodat de bouwer in de browser en de uitvoering op de server
 * dezelfde regels gebruiken. De uitvoering staat in src/lib/automations.ts.
 *
 * Meer dan in Monday: meerdere acties en voorwaarden per automatisering, "van … naar …" bij elke kolom, een knop op
 * het item, terugkerende triggers die per item kunnen draaien, e-mail én meldingen, kolomwaarden in teksten
 * ({kolom:Status}), en een logboek per automatisering.
 */
import { z } from "zod";
import { isTeamsWorkflowUrl } from "./teams";
import { isWebhookUrl } from "./webhook-model";
import { FILTER_OPS, dayOf, describeFileValue, isSubitemRow, type DateValue, type DbSchema, type PropValue, type Property, type Props } from "./db-model";

const id = z.string().min(1).max(40);
const uuid = z.uuid();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const text = (max: number) => z.string().max(max);

// ---------------------------------------------------------------------------------------------
// Triggers
// ---------------------------------------------------------------------------------------------

export const triggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("itemCreated") }),
  /** Een kolom verandert; optioneel alleen van en/of naar een bepaalde waarde (optie-id, "true"/"false", of "" = leeg). */
  z.object({ type: z.literal("columnChanged"), column: id, from: z.string().max(40).nullable().optional(), to: z.string().max(40).nullable().optional() }),
  z.object({ type: z.literal("groupChanged"), to: id.nullable().optional() }),
  /** Iemand komt in een persoonskolom; optioneel alleen een bepaald persoon. */
  z.object({ type: z.literal("personAssigned"), column: id, person: uuid.nullable().optional() }),
  z.object({ type: z.literal("nameChanged") }),
  z.object({ type: z.literal("itemDeleted") }),
  /** De datum in een kolom komt eraan: offsetDays dagen ervoor (negatief) of erna (positief), op een tijdstip. */
  z.object({ type: z.literal("dateArrives"), column: id, offsetDays: z.number().int().min(-365).max(365), time }),
  /** Elke dag, werkdag, week (op weekday 1 = maandag) of maand (op monthDay; 31 = laatste dag). */
  z.object({
    type: z.literal("recurring"),
    every: z.enum(["day", "weekday", "week", "month"]),
    weekday: z.number().int().min(1).max(7).optional(),
    monthDay: z.number().int().min(1).max(31).optional(),
    time,
    /** Acties uitvoeren voor elk item dat aan de voorwaarden voldoet, in plaats van één keer voor het bord. */
    perItem: z.boolean().optional(),
  }),
  /** Een knop op het item (menu ⋯ en de itempagina). */
  z.object({ type: z.literal("button"), label: text(60) }),
  /** 4.7: iemand schrijft een update op het item (niet de updates van automatiseringen zelf). */
  z.object({ type: z.literal("updateAdded") }),
  /** 4.7: er komt een item binnen via een formulier van dit bord. */
  z.object({ type: z.literal("formSubmitted") }),
  /** 4.7: het laatste open subitem van een item gaat op klaar (draait op het hoofditem). */
  z.object({ type: z.literal("subitemsDone") }),
  /** 4.7: alles waar het item op wacht (kolom *Wacht op*) is klaar. */
  z.object({ type: z.literal("dependencyDone") }),
]);
export type Trigger = z.infer<typeof triggerSchema>;
export type TriggerType = Trigger["type"];

export const TRIGGER_LABELS: Record<TriggerType, string> = {
  itemCreated: "Als een item gemaakt wordt",
  columnChanged: "Als een kolom verandert",
  groupChanged: "Als een item naar een groep gaat",
  personAssigned: "Als iemand wordt toegewezen",
  nameChanged: "Als de naam van een item verandert",
  itemDeleted: "Als een item verwijderd wordt",
  dateArrives: "Als een datum eraan komt",
  recurring: "Elke dag, week of maand",
  button: "Als iemand op een knop klikt",
  updateAdded: "Als er een update bij komt",
  formSubmitted: "Als er een formulier binnenkomt",
  subitemsDone: "Als alle subitems klaar zijn",
  dependencyDone: "Als alles waar een item op wacht klaar is",
};

/** Triggers die alleen op items kunnen (niet bij een automatisering op subitems). */
export const ITEM_ONLY_TRIGGERS: ReadonlySet<TriggerType> = new Set(["button", "formSubmitted", "subitemsDone"]);

/** Triggers zonder item (bij "recurring" zonder perItem): alleen acties die geen item nodig hebben. */
export const isTimed = (t: Trigger) => t.type === "dateArrives" || t.type === "recurring";

// ---------------------------------------------------------------------------------------------
// Voorwaarden ("en alleen als"): dezelfde filters als in databases.
// ---------------------------------------------------------------------------------------------

export const conditionSchema = z.object({
  property: id,
  op: z.enum(FILTER_OPS),
  value: z.unknown().optional(),
  /** R55: bij een automatisering op subitems een voorwaarde op het hoofditem ("en het hoofditem is In de maak"). */
  on: z.literal("parent").optional(),
});
export type Condition = z.infer<typeof conditionSchema>;

// ---------------------------------------------------------------------------------------------
// Acties
// ---------------------------------------------------------------------------------------------

export const recipientsSchema = z.object({
  users: z.array(uuid).max(50).default([]),
  /** Iedereen in deze persoonskolommen van het item. */
  columns: z.array(id).max(10).default([]),
  /** Wie het item maakte. */
  creator: z.boolean().optional(),
  /** Wie de wijziging deed die de automatisering startte. */
  actor: z.boolean().optional(),
});
export type Recipients = z.infer<typeof recipientsSchema>;

export const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("setValue"), column: id, value: z.unknown(), on: z.literal("parent").optional() }),
  z.object({ type: z.literal("clear"), column: id, on: z.literal("parent").optional() }),
  z.object({ type: z.literal("setDate"), column: id, days: z.number().int().min(-3650).max(3650), on: z.literal("parent").optional() }),
  z.object({ type: z.literal("shiftDate"), column: id, days: z.number().int().min(-3650).max(3650) }),
  z.object({ type: z.literal("increment"), column: id, by: z.number().finite() }),
  z.object({ type: z.literal("moveToGroup"), group: id, on: z.literal("parent").optional() }),
  /** R21: naar de archiefgroep van het bord (die komt er zo nodig bij). */
  z.object({ type: z.literal("archive"), on: z.literal("parent").optional() }),
  z.object({
    type: z.literal("assign"),
    column: id,
    who: z.enum(["creator", "actor", "users"]),
    users: z.array(uuid).max(20).optional(),
    mode: z.enum(["add", "replace"]).default("add"),
  }),
  z.object({ type: z.literal("notify"), to: recipientsSchema, message: text(500) }),
  z.object({ type: z.literal("email"), to: recipientsSchema, subject: text(150), message: text(5000) }),
  z.object({
    type: z.literal("createItem"),
    /** Ander bord (of null = dit bord). */
    boardId: uuid.nullable().optional(),
    group: id.nullable().optional(),
    name: text(300),
    /** Waarden van kolommen met dezelfde naam meenemen van het item dat de automatisering startte. */
    copyValues: z.boolean().optional(),
  }),
  z.object({ type: z.literal("duplicate"), group: id.nullable().optional() }),
  z.object({ type: z.literal("delete") }),
  z.object({ type: z.literal("addUpdate"), text: text(5000), on: z.literal("parent").optional() }),
  z.object({ type: z.literal("rename"), name: text(300) }),
  /** 4.12: bericht in een Teams-kanaal, via de link van een Teams-workflow bij dat kanaal. */
  z.object({
    type: z.literal("teams"),
    url: z.string().max(2000).refine(isTeamsWorkflowUrl, "Plak de link van een Teams-workflow (https://…logic.azure.com/… of …powerplatform.com/…)."),
    channel: text(80).optional(),
    message: text(1000),
  }),
  /** 4.7: het item (of met on: "parent" het hoofditem) op klaar: de Klaar-optie van de status, of het vinkje Klaar. */
  z.object({ type: z.literal("complete"), on: z.literal("parent").optional() }),
  /**
   * 4.7: een to-do in de Notities van de ontvangers (alleen wie het item mag zien), met een link naar het item. Het
   * item toont de to-do dan onder Notities. Datum: uit een datumkolom van het item, anders vandaag + days, anders geen.
   */
  z.object({
    type: z.literal("todo"),
    to: recipientsSchema,
    title: text(300),
    dateColumn: id.nullable().optional(),
    days: z.number().int().min(-3650).max(3650).nullable().optional(),
  }),
  /** 4.7: een uitnodiging in Outlook (per mail) op de datum van een kolom van het item. */
  z.object({
    type: z.literal("meeting"),
    to: recipientsSchema,
    dateColumn: id,
    title: text(150),
    /** Duur als de datum een begintijd heeft maar geen eindtijd. */
    minutes: z.number().int().min(5).max(600).default(30),
    message: text(2000),
  }),
  /** 4.7: een webhook (POST met JSON) naar een https-adres op internet, bijvoorbeeld Power Automate, Zapier of Make. */
  z.object({
    type: z.literal("webhook"),
    url: z.string().max(2000).refine(isWebhookUrl, "Gebruik een https-adres op internet (geen intern adres, geen andere poort)."),
    /** Ondertekent het bericht (kop X-Homebase-Signature). */
    secret: text(200).optional(),
    message: text(1000).optional(),
  }),
]);
export type Action = z.infer<typeof actionSchema>;
export type ActionType = Action["type"];

export const ACTION_LABELS: Record<ActionType, string> = {
  setValue: "Zet een kolom op een waarde",
  clear: "Maak een kolom leeg",
  setDate: "Zet een datum (vandaag ± dagen)",
  shiftDate: "Schuif een datum op",
  increment: "Tel op bij een getal",
  moveToGroup: "Verplaats het item naar een groep",
  archive: "Archiveer het item",
  assign: "Wijs iemand toe",
  notify: "Stuur een melding",
  email: "Stuur een e-mail",
  createItem: "Maak een nieuw item",
  duplicate: "Dupliceer het item",
  delete: "Verwijder het item",
  addUpdate: "Schrijf een update op het item",
  rename: "Hernoem het item",
  teams: "Stuur een bericht naar een Teams-kanaal",
  complete: "Zet het item op klaar",
  todo: "Maak een to-do",
  meeting: "Stuur een uitnodiging voor Outlook",
  webhook: "Roep een webhook aan",
};

/** R55: acties die bij een automatisering op subitems ook het hoofditem kunnen aanpassen (`on: "parent"`). */
export const PARENT_ACTIONS: ReadonlySet<ActionType> = new Set(["setValue", "clear", "setDate", "moveToGroup", "archive", "addUpdate", "complete"]);
export const onParent = (x: Action | Condition) => "on" in x && x.on === "parent";

/** Acties die zonder item kunnen (terugkerend voor het hele bord, of nadat een item verwijderd is). */
export const BOARD_ACTIONS: ReadonlySet<ActionType> = new Set(["notify", "email", "createItem", "teams", "todo", "webhook"]);

export const automationInput = z.object({
  name: text(120).default(""),
  enabled: z.boolean().default(true),
  /** R55: draait op items (standaard) of op subitems. */
  level: z.enum(["item", "subitem"]).optional(),
  trigger: triggerSchema,
  conditions: z.array(conditionSchema).max(10).default([]),
  actions: z.array(actionSchema).min(1, "Kies minstens één actie.").max(10),
});
export type AutomationInput = z.infer<typeof automationInput>;

/** Hoort deze rij bij de automatisering? Een automatisering op items slaat subitems over, en andersom. */
export function levelFits(a: Pick<AutomationInput, "level">, schema: DbSchema, props: Props | null | undefined): boolean {
  return isSubitemRow(schema, props) === (a.level === "subitem");
}

export interface Automation extends AutomationInput {
  id: string;
  createdBy: string;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  lastRunAt: string | null;
  runCount: number;
  lastError: string | null;
}

// ---------------------------------------------------------------------------------------------
// Klopt een gebeurtenis met de trigger?
// ---------------------------------------------------------------------------------------------

export interface ItemEvent {
  /**
   * created, updated, deleted: het item zelf. comment: er kwam een update bij. subitemsDone en dependencyDone leidt
   * src/lib/automations.ts af uit een wijziging van een ander item (een subitem, of iets waar dit item op wacht).
   */
  kind: "created" | "updated" | "deleted" | "comment" | "subitemsDone" | "dependencyDone";
  before: { title: string; props: Props } | null;
  after: { title: string; props: Props };
  /** Het item kwam binnen via een formulier. */
  viaForm?: boolean;
}

/** Een waarde als sleutel om "van" en "naar" mee te vergelijken: optie-id, "true"/"false", of "" voor leeg. */
export function valueKey(v: PropValue | undefined): string {
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return "";
  if (typeof v === "boolean") return v ? "true" : "";
  if (Array.isArray(v)) return [...v].sort().join(",");
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export function eventMatches(trigger: Trigger, schema: DbSchema, ev: ItemEvent): boolean {
  const before = ev.before?.props ?? {};
  const after = ev.after.props;
  switch (trigger.type) {
    case "itemCreated":
      return ev.kind === "created";
    case "itemDeleted":
      return ev.kind === "deleted";
    case "nameChanged":
      return ev.kind === "updated" && ev.before !== null && ev.before.title !== ev.after.title;
    case "columnChanged": {
      if (ev.kind !== "updated") return false;
      const a = valueKey(before[trigger.column]);
      const b = valueKey(after[trigger.column]);
      if (a === b) return false;
      if (trigger.from !== undefined && trigger.from !== null && a !== trigger.from) return false;
      if (trigger.to !== undefined && trigger.to !== null && b !== trigger.to) return false;
      return true;
    }
    case "groupChanged": {
      const gp = schema.board?.groupProperty;
      if (!gp || ev.kind !== "updated") return false;
      const b = valueKey(after[gp]);
      return valueKey(before[gp]) !== b && (!trigger.to || b === trigger.to);
    }
    case "personAssigned": {
      if (ev.kind === "deleted") return false;
      const old = new Set((before[trigger.column] as string[] | null) ?? []);
      const added = ((after[trigger.column] as string[] | null) ?? []).filter((p) => !old.has(p));
      return trigger.person ? added.includes(trigger.person) : added.length > 0;
    }
    case "updateAdded":
      return ev.kind === "comment";
    case "formSubmitted":
      return ev.kind === "created" && ev.viaForm === true;
    case "subitemsDone":
      return ev.kind === "subitemsDone";
    case "dependencyDone":
      return ev.kind === "dependencyDone";
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------------------------
// Tijd (alles in Nederlandse tijd)
// ---------------------------------------------------------------------------------------------

export const TIME_ZONE = "Europe/Amsterdam";

/** Datum ("2026-12-01"), tijd ("09:05") en weekdag (1 = maandag) in Nederlandse tijd. */
export function localParts(d: Date, timeZone = TIME_ZONE) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  const weekday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday) + 1;
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}`, weekday };
}

function daysInMonth(day: string) {
  const [y, m] = day.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}

/** Valt een terugkerende trigger op deze (lokale) dag? */
export function recurringDue(t: Extract<Trigger, { type: "recurring" }>, local: { day: string; weekday: number }): boolean {
  switch (t.every) {
    case "day":
      return true;
    case "weekday":
      return local.weekday <= 5;
    case "week":
      return local.weekday === (t.weekday ?? 1);
    case "month": {
      const d = Number(local.day.slice(8));
      const want = Math.min(t.monthDay ?? 1, daysInMonth(local.day));
      return d === want;
    }
  }
}

/** Datum van het item waarvoor een "datum komt eraan"-trigger vandaag afgaat: item + offset = vandaag. */
export function itemDayFor(today: string, offsetDays: number): string {
  const [y, m, d] = today.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - offsetDays));
  return dt.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------------------------
// Teksten met waarden: {item}, {bord}, {groep}, {wie}, {datum}, {link}, {kolom:Naam}
// ---------------------------------------------------------------------------------------------

export const PLACEHOLDERS = ["{item}", "{bord}", "{groep}", "{wie}", "{datum}", "{link}", "{kolom:Naam}"] as const;

const MONTHS = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
export function longDay(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** Een waarde als leesbare tekst (voor meldingen, mails en {kolom:…}). */
export function valueText(property: Property, value: PropValue | undefined, people: Record<string, string>): string {
  if (value === null || value === undefined || value === "") return "";
  switch (property.type) {
    case "select":
    case "status":
      return property.options?.find((o) => o.id === value)?.name ?? "";
    case "multiSelect":
      return ((value as string[]) ?? []).map((v) => property.options?.find((o) => o.id === v)?.name).filter(Boolean).join(", ");
    case "person":
      return ((value as string[]) ?? []).map((v) => people[v] ?? "Onbekend").join(", ");
    case "checkbox":
      return value === true ? "ja" : "nee";
    case "date": {
      const day = dayOf(value);
      if (!day) return "";
      const v = value as DateValue;
      return longDay(day) + (v.start.length === 16 ? ` ${v.start.slice(11)}` : "");
    }
    case "files":
      return ((value as string[]) ?? []).map((v) => (describeFileValue(v).kind === "upload" ? describeFileValue(v).name : v)).join(", ");
    default:
      return Array.isArray(value) ? value.join(", ") : String(value);
  }
}

export interface TemplateContext {
  item?: { title: string; props: Props; id: string } | null;
  boardTitle: string;
  actorName: string;
  people: Record<string, string>;
  schema: DbSchema;
  today: string;
  appUrl: string;
}

export function renderTemplate(template: string, ctx: TemplateContext): string {
  const gp = ctx.schema.board ? ctx.schema.properties.find((p) => p.id === ctx.schema.board!.groupProperty) : undefined;
  return template.replace(/\{(item|bord|groep|wie|datum|link|kolom:([^}]{1,100}))\}/g, (_m, key: string, col?: string) => {
    if (key === "item") return ctx.item?.title || "Naamloos";
    if (key === "bord") return ctx.boardTitle || "Bord";
    if (key === "groep") return gp && ctx.item ? valueText(gp, ctx.item.props[gp.id], ctx.people) : "";
    if (key === "wie") return ctx.actorName;
    if (key === "datum") return longDay(ctx.today);
    if (key === "link") return ctx.item ? `${ctx.appUrl}/p/${ctx.item.id}` : ctx.appUrl;
    const prop = ctx.schema.properties.find((p) => p.name.toLowerCase() === col!.trim().toLowerCase());
    return prop && ctx.item ? valueText(prop, ctx.item.props[prop.id], ctx.people) : "";
  });
}

// ---------------------------------------------------------------------------------------------
// Een automatisering als zin, zoals Monday ze toont
// ---------------------------------------------------------------------------------------------

const WEEKDAYS = ["maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag"];

function optionName(schema: DbSchema, column: string, key: string | null | undefined): string {
  const p = schema.properties.find((x) => x.id === column);
  if (key === "") return "leeg";
  if (!p || !key) return "?";
  if (p.type === "checkbox") return key === "true" ? "aangevinkt" : "uitgevinkt";
  return p.options?.find((o) => o.id === key)?.name ?? key;
}

const colName = (schema: DbSchema, id: string) => schema.properties.find((p) => p.id === id)?.name ?? "(verwijderde kolom)";
const groupName = (schema: DbSchema, id: string | null | undefined) => {
  const gp = schema.board ? schema.properties.find((p) => p.id === schema.board!.groupProperty) : undefined;
  return gp?.options?.find((o) => o.id === id)?.name ?? "(verwijderde groep)";
};

export function describeTrigger(t: Trigger, schema: DbSchema, people: Record<string, string> = {}): string {
  switch (t.type) {
    case "itemCreated":
      return "Als een item gemaakt wordt";
    case "itemDeleted":
      return "Als een item verwijderd wordt";
    case "nameChanged":
      return "Als de naam van een item verandert";
    case "columnChanged": {
      let s = `Als ${colName(schema, t.column)} verandert`;
      if (t.from !== undefined && t.from !== null) s += ` van ${optionName(schema, t.column, t.from)}`;
      if (t.to !== undefined && t.to !== null) s += ` naar ${optionName(schema, t.column, t.to)}`;
      return s;
    }
    case "groupChanged":
      return t.to ? `Als een item naar de groep ${groupName(schema, t.to)} gaat` : "Als een item naar een andere groep gaat";
    case "personAssigned":
      return `Als ${t.person ? people[t.person] ?? "iemand" : "iemand"} wordt toegewezen bij ${colName(schema, t.column)}`;
    case "dateArrives": {
      const n = Math.abs(t.offsetDays);
      const when = t.offsetDays === 0 ? "aanbreekt" : `over ${n} ${n === 1 ? "dag" : "dagen"} is`;
      return t.offsetDays > 0 ? `${n} ${n === 1 ? "dag" : "dagen"} na de datum in ${colName(schema, t.column)}, om ${t.time}` : `Als de datum in ${colName(schema, t.column)} ${when}, om ${t.time}`;
    }
    case "recurring": {
      const base =
        t.every === "day" ? "Elke dag" : t.every === "weekday" ? "Elke werkdag" : t.every === "week" ? `Elke ${WEEKDAYS[(t.weekday ?? 1) - 1]}` : (t.monthDay ?? 1) >= 31 ? "Elke laatste dag van de maand" : `Elke ${t.monthDay ?? 1}e van de maand`;
      return `${base} om ${t.time}${t.perItem ? ", voor elk item" : ""}`;
    }
    case "button":
      return `Als iemand op de knop "${t.label || "Uitvoeren"}" klikt`;
    case "updateAdded":
      return "Als er een update bij een item komt";
    case "formSubmitted":
      return "Als er een formulier binnenkomt";
    case "subitemsDone":
      return "Als alle subitems van een item klaar zijn";
    case "dependencyDone":
      return "Als alles waar een item op wacht klaar is";
  }
}

function describeRecipients(to: Recipients, schema: DbSchema, people: Record<string, string>, sub = false) {
  // Op subitems komt een kolom van het hoofditem (zoals de Eigenaar van de campagne) uit het hoofditem.
  const ofParent = (c: string) => sub && schema.properties.find((p) => p.id === c)?.level === "item";
  const parts = [
    ...to.users.map((u) => people[u] ?? "een collega"),
    ...to.columns.map((c) => `iedereen in ${colName(schema, c)}${ofParent(c) ? " van het hoofditem" : ""}`),
    ...(to.creator ? ["de maker van het item"] : []),
    ...(to.actor ? ["wie de wijziging deed"] : []),
  ];
  return parts.length ? parts.join(", ") : "niemand";
}

export function describeAction(a: Action, schema: DbSchema, people: Record<string, string> = {}, sub = false): string {
  const text = describeOwnAction(a, schema, people, sub);
  if (!onParent(a)) return text;
  // "zet Status op Klaar" → "zet bij het hoofditem Status op Klaar"; "archiveer het item" → "archiveer het hoofditem".
  return text.includes("het item") ? text.replace(/het item/g, "het hoofditem") : text.replace(/^(\S+) /, "$1 bij het hoofditem ");
}

function describeOwnAction(a: Action, schema: DbSchema, people: Record<string, string> = {}, sub = false): string {
  switch (a.type) {
    case "setValue": {
      const p = schema.properties.find((x) => x.id === a.column);
      return `zet ${colName(schema, a.column)} op ${p ? valueText(p, a.value as PropValue, people) || "leeg" : "?"}`;
    }
    case "clear":
      return `maak ${colName(schema, a.column)} leeg`;
    case "setDate":
      return `zet ${colName(schema, a.column)} op ${a.days === 0 ? "vandaag" : a.days > 0 ? `vandaag + ${a.days} dagen` : `vandaag − ${-a.days} dagen`}`;
    case "shiftDate":
      return `schuif ${colName(schema, a.column)} ${Math.abs(a.days)} ${Math.abs(a.days) === 1 ? "dag" : "dagen"} ${a.days >= 0 ? "op" : "terug"}`;
    case "increment":
      return `tel ${a.by} op bij ${colName(schema, a.column)}`;
    case "moveToGroup":
      return `verplaats het item naar ${groupName(schema, a.group)}`;
    case "archive":
      return "archiveer het item";
    case "assign": {
      const who = a.who === "creator" ? "de maker van het item" : a.who === "actor" ? "wie de wijziging deed" : (a.users ?? []).map((u) => people[u] ?? "een collega").join(", ") || "niemand";
      return `${a.mode === "replace" ? "vervang" : "voeg"} ${who} ${a.mode === "replace" ? "als" : "toe aan"} ${colName(schema, a.column)}`;
    }
    case "notify":
      return `stuur een melding naar ${describeRecipients(a.to, schema, people, sub)}`;
    case "email":
      return `mail ${describeRecipients(a.to, schema, people, sub)}`;
    case "createItem":
      return `maak een item "${a.name || "{item}"}"${a.boardId ? " op een ander bord" : a.group ? ` in ${groupName(schema, a.group)}` : ""}`;
    case "duplicate":
      return a.group ? `dupliceer het item naar ${groupName(schema, a.group)}` : "dupliceer het item";
    case "delete":
      return "verwijder het item";
    case "addUpdate":
      return "schrijf een update op het item";
    case "rename":
      return `hernoem het item naar "${a.name}"`;
    case "teams":
      return `stuur een bericht naar Teams${a.channel ? ` (${a.channel})` : ""}`;
    case "complete":
      return "zet het item op klaar";
    case "todo":
      return `maak een to-do "${a.title || "{item}"}" voor ${describeRecipients(a.to, schema, people, sub)}${a.dateColumn ? ` op ${colName(schema, a.dateColumn)}` : typeof a.days === "number" ? ` op ${a.days === 0 ? "vandaag" : a.days > 0 ? `vandaag + ${a.days} dagen` : `vandaag − ${-a.days} dagen`}` : ""}`;
    case "meeting":
      return `nodig ${describeRecipients(a.to, schema, people, sub)} uit in Outlook op ${colName(schema, a.dateColumn)}`;
    case "webhook": {
      let host = "";
      try {
        host = new URL(a.url).host;
      } catch {
        /* hoort niet: het adres is gecontroleerd */
      }
      return `roep een webhook aan${host ? ` (${host})` : ""}`;
    }
  }
}

export function describeAutomation(a: Pick<AutomationInput, "trigger" | "conditions" | "actions" | "level">, schema: DbSchema, people: Record<string, string> = {}) {
  const cond = a.conditions.length ? `, en alleen als ${a.conditions.map((c) => describeCondition(c, schema, people)).join(" en ")}` : "";
  let s = `${describeTrigger(a.trigger, schema, people)}${cond}, dan ${a.actions.map((x) => describeAction(x, schema, people, a.level === "subitem")).join(", en ")}.`;
  // Op subitems: "een item" wordt "een subitem"; wat over het hoofditem gaat, zegt dat zelf al.
  if (a.level === "subitem") s = s.replace(/\b(een|het|elk) item\b/g, "$1 subitem").replace(/\bvan het item\b/g, "van het subitem");
  return s;
}

const OP_TEXT: Partial<Record<Condition["op"], string>> = {
  is: "is",
  isNot: "is niet",
  contains: "bevat",
  notContains: "bevat niet",
  isEmpty: "is leeg",
  isNotEmpty: "is niet leeg",
  eq: "is gelijk aan",
  gt: "is groter dan",
  lt: "is kleiner dan",
  checked: "is aangevinkt",
  unchecked: "is niet aangevinkt",
  today: "is vandaag",
  overdue: "is verlopen",
  next7: "valt in de komende 7 dagen",
  thisWeek: "valt deze week",
  onOrBeforeToday: "is vandaag of eerder",
  notDone: "is nog open",
  done: "is klaar",
  isAnyOf: "is",
  isNoneOf: "is niet",
};

/** "In de maak, Herzien of Live". */
function orList(names: string[]) {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} of ${names[names.length - 1]}`;
}

export function describeCondition(c: Condition, schema: DbSchema, people: Record<string, string> = {}) {
  const p = schema.properties.find((x) => x.id === c.property);
  const name = c.property === "title" ? "de naam" : p ? (schema.board?.groupProperty === p.id ? "de groep" : p.name) : "(verwijderde kolom)";
  const list = (c.op === "isAnyOf" || c.op === "isNoneOf") && Array.isArray(c.value) ? (c.value as unknown[]).map((v) => p?.options?.find((o) => o.id === v)?.name ?? (p?.type === "person" ? people[String(v)] : undefined) ?? "(verwijderde optie)") : null;
  const val = list ? ` ${orList(list)}` : c.value === undefined || c.value === null || c.value === "" ? "" : p ? ` ${valueText(p, (p.type === "person" || p.type === "multiSelect" ? [c.value] : c.value) as PropValue, people) || String(c.value)}` : ` ${String(c.value)}`;
  return `${c.on === "parent" ? `bij het hoofditem ${name}` : name} ${OP_TEXT[c.op] ?? c.op}${val}`;
}

/** Kolommen en groepen waar een automatisering naar verwijst (om automatiseringen met verborgen delen af te schermen). */
export function referencedTargets(a: Pick<AutomationInput, "trigger" | "conditions" | "actions">, schema: DbSchema) {
  const columns = new Set<string>();
  const groups = new Set<string>();
  const gp = schema.board?.groupProperty;
  const t = a.trigger;
  if ("column" in t) columns.add(t.column);
  if (t.type === "groupChanged" && t.to) groups.add(t.to);
  if (t.type === "columnChanged" && t.column === gp) {
    if (t.from) groups.add(t.from);
    if (t.to) groups.add(t.to);
  }
  for (const c of a.conditions) {
    if (c.property !== "title") columns.add(c.property);
    if (c.property === gp && typeof c.value === "string") groups.add(c.value);
  }
  for (const x of a.actions) {
    if ("column" in x) columns.add(x.column);
    if (x.type === "moveToGroup") groups.add(x.group);
    if ((x.type === "createItem" && !x.boardId) || x.type === "duplicate") if (x.group) groups.add(x.group);
    if (x.type === "notify" || x.type === "email" || x.type === "todo" || x.type === "meeting") x.to.columns.forEach((c) => columns.add(c));
    if ((x.type === "todo" || x.type === "meeting") && x.dateColumn) columns.add(x.dateColumn);
    if (x.type === "setValue" && x.column === gp && typeof x.value === "string") groups.add(x.value);
  }
  if (gp) columns.delete(gp);
  return { columns, groups };
}
