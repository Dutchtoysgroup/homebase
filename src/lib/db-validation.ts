/**
 * Validatie bij het lezen en opslaan van databases. De browser gebruikt alleen de hieruit afgeleide
 * typen en de hulpjes uit db-model, zodat hij de validators niet bij elk bord hoeft te downloaden.
 */
import { z } from "zod";
import { COLORS, FILTER_OPS, FORM_AUDIENCES, NUMBER_FORMATS, NUMBER_SUMMARIES, PROPERTY_TYPES, ROLLUP_FNS, STATUS_GROUPS, TIMELINE_SCALES, VIEW_TYPES } from "./db-model";
import { RULE_TARGETS } from "./board-model";

const id = z.string().min(1).max(40);
const optionSchema = z.object({
  id,
  name: z.string().max(100),
  color: z.enum(COLORS),
  group: z.enum(STATUS_GROUPS).optional(),
  /** Notities en taken (scherm Notities): is deze lijst voor notities of taken, in welke map, en welke weergave. */
  kind: z.enum(["note", "task"]).optional(),
  folder: id.optional(),
  view: z.enum(["list", "board", "calendar"]).optional(),
  /**
   * Bord: archiefgroep (R5). Standaard dicht, en de items worden pas geladen als je hem openklapt, zodat een groot
   * archief een bord niet traag maakt.
   */
  archive: z.boolean().optional(),
  /** Gearchiveerde groep (1.64): wanneer en door wie (gebruikers-id). De server zet dit bij het archiveren. */
  archivedAt: z.string().max(40).optional(),
  archivedBy: z.string().max(60).optional(),
});
export type Option = z.infer<typeof optionSchema>;

const propertySchema = z.object({
  id,
  name: z.string().max(100),
  type: z.enum(PROPERTY_TYPES),
  options: z.array(optionSchema).max(200).optional(),
  /** Mappen voor de opties (lijsten op het scherm Notities), in volgorde. */
  folders: z.array(z.object({ id, name: z.string().max(60) })).max(30).optional(),
  /** Relatie: met welke database. */
  relation: z.object({ databaseId: z.uuid() }).optional(),
  /**
   * Subitems: deze relatie naar de eigen database wijst naar het
   * hoofditem. Een bord toont zulke rijen onder hun hoofditem in plaats van los in een groep.
   */
  subitems: z.boolean().optional(),
  /**
   * Op een bord met subitems: hoort deze kolom bij de items, bij de subitems, of (leeg) bij allebei. Zo heeft een
   * subitem eigen kolommen, zoals in Monday, terwijl alles in één database blijft (rechten, zoeken, automatiseringen).
   */
  level: z.enum(["item", "subitem"]).optional(),
  /** Afhankelijkheden (tijdlijn): deze relatie naar de eigen database betekent "wacht op". */
  dependsOn: z.boolean().optional(),
  /** Samentelling: via welke relatie, welk veld daar (of "title"), en hoe. */
  /** `onlyOpen`: alleen gekoppelde rijen die nog niet klaar of gestopt zijn (R7). */
  rollup: z.object({ relation: id, target: id, fn: z.enum(ROLLUP_FNS), onlyOpen: z.boolean().optional() }).optional(),
  /** Formule, zie src/lib/formula.ts. */
  formula: z.object({ expression: z.string().max(2000) }).optional(),
  /** ID: voorvoegsel, bijvoorbeeld "TAAK" geeft TAAK-12. */
  idPrefix: z.string().max(10).optional(),
  /** Getal: hoe tonen. */
  numberFormat: z.enum(NUMBER_FORMATS).optional(),
  /** Getal: eigen eenheid achter het getal (bij gewone getallen), bijvoorbeeld "stuks" of "uur". */
  numberUnit: z.string().trim().max(12).optional(),
  /** Getal: wat er op een bord onder de groep staat (som, gemiddelde, …). */
  numberSummary: z.enum(NUMBER_SUMMARIES).optional(),
  /** Keuze of status: de keuze (id) die een nieuwe rij krijgt als er niets is ingevuld. */
  defaultOption: id.optional(),
});
export type Property = z.infer<typeof propertySchema>;

const filterSchema = z.object({
  /** Veld-id, of "title". */
  property: id,
  op: z.enum(FILTER_OPS),
  value: z.unknown().optional(),
});
export type Filter = z.infer<typeof filterSchema>;

export const sortSchema = z.object({ property: id, subitemProperty: id.optional(), dir: z.enum(["asc", "desc"]) });
export type Sort = z.infer<typeof sortSchema>;

/** Een bord als bron van een kalender: in het kalenderblok op een pagina, of als extra bron in een weergave. */
export const calendarSourceSchema = z.object({
  databaseId: z.string().uuid(),
  /** De datumkolom van de items; leeg = de deadline van het bord; null = geen items. */
  dateProperty: id.nullable().optional(),
  /** De datumkolom van de subitems; leeg = hun deadline; null = geen subitems. */
  subitemDateProperty: id.nullable().optional(),
  /** Welke groepen: alle (zonder archief), de bovenste groep (schuift mee), of een eigen keuze. */
  groups: z.union([z.literal("all"), z.literal("top"), z.array(id).max(100)]).optional(),
  /** Alleen items en subitems die hieraan voldoen, op kolommen van dit bord. */
  filters: z.array(filterSchema).max(10).optional(),
});
export type CalendarSource = z.infer<typeof calendarSourceSchema>;

const formSchema = z.object({
  title: z.string().max(200).default(""),
  description: z.string().max(2000).default(""),
  /** Vragen, in volgorde. `property` is een veld-id, of "title" voor de naam van de nieuwe rij. */
  questions: z
    .array(
      z.object({
        property: id,
        label: z.string().max(200).optional(),
        help: z.string().max(500).optional(),
        required: z.boolean().default(false),
        /** Keuze, meerkeuze of status: alleen deze keuze-id's staan in het formulier. Leeg of afwezig = alle keuzes. */
        options: z.array(id).max(100).optional(),
      }),
    )
    .max(40)
    .default([]),
  /** Wie hem mag invullen. "everyone" kan alleen iemand met volledige toegang aanzetten. */
  audience: z.enum(FORM_AUDIENCES).default("members"),
  /** Dicht: niemand kan hem nog invullen. */
  closed: z.boolean().optional(),
  /** Tekst na het versturen. */
  thanks: z.string().max(500).optional(),
  /** Op een bord: de groep (keuze-id van het groepveld) waarin een inzending binnenkomt. Zonder: de standaard. */
  group: id.optional(),
});
export type FormConfig = z.infer<typeof formSchema>;

const viewSchema = z.object({
  id,
  name: z.string().max(60),
  type: z.enum(VIEW_TYPES),
  filters: z.array(filterSchema).max(10).default([]),
  sorts: z.array(sortSchema).max(5).default([]),
  /** Tabel: optioneel groeperen. Bord: verplicht (keuze, status, persoon of vinkje). */
  groupBy: id.nullable().optional(),
  /** Kalender en tijdlijn: welk datumveld (bij de tijdlijn met begin en eind). */
  dateProperty: id.nullable().optional(),
  /** Tijdlijn: zoomniveau. */
  timelineScale: z.enum(TIMELINE_SCALES).optional(),
  /** Formulier: vragen die als nieuwe rij binnenkomen. */
  form: formSchema.optional(),
  calendarRange: z.enum(["week", "month"]).optional(),
  showWeekends: z.boolean().optional(),
  /** Kalender: andere borden die meedoen. Ieder ziet daarvan alleen wat hij op dat bord mag zien. */
  calendarSources: z.array(calendarSourceSchema).max(9).optional(),
  /** Zichtbare velden, in volgorde. Leeg/afwezig = alle velden. */
  visible: z.array(id).max(50).optional(),
  /**
   * Hoofdtabel van een bord: verborgen kolommen (werkbalk, *Verbergen*). Los van `visible`, zodat een kolom die later
   * bijkomt gewoon zichtbaar is.
   */
  hidden: z.array(id).max(100).optional(),
  /** Voorwaardelijke kleur: de eerste regel die klopt, kleurt de rij of kaart. */
  colorRules: z.array(filterSchema.extend({ color: z.enum(COLORS) })).max(10).optional(),
  /**
   * *Mijn weergave* (2.1): iedereen ziet hier alleen de items waar hij of zij in een persoonskolom staat, ook als
   * dat via een subitem is. Eén gedeelde weergave, met voor ieder een eigen inhoud.
   */
  mine: z.boolean().optional(),
});
export type View = z.infer<typeof viewSchema>;

export const dbSchemaSchema = z.object({
  properties: z.array(propertySchema).max(50),
  views: z.array(viewSchema).min(1).max(20),
  /** Vergrendeld: alleen wie volledige toegang heeft, mag velden en weergaven aanpassen; rijen blijven bewerkbaar. */
  locked: z.boolean().optional(),
  /**
   * Verwijderde weergaven (hooguit 20, 30 dagen), om terug te zetten. Houdt de server zelf bij in saveSchema: wat
   * een gebruiker hier meestuurt, telt niet.
   */
  viewTrash: z.array(viewSchema.extend({ deletedAt: z.string().max(40), deletedBy: z.string().max(40).optional() })).max(20).optional(),
  /**
   * Sjablonen voor nieuwe rijen: naam, waarden en de inhoud van de rijpagina (BlockNote-blokken).
   * In de titel wordt {datum} vervangen door de datum van vandaag.
   */
  templates: z
    .array(
      z.object({
        id,
        name: z.string().min(1).max(100),
        title: z.string().max(300).default(""),
        props: z.record(z.string(), z.unknown()).default({}),
        blocks: z.array(z.unknown()).max(1000).optional(),
        /** Standaardsjabloon: een nieuwe rij die je in de app maakt, begint hiermee. Hooguit één sjabloon. */
        default: z.boolean().optional(),
      }),
    )
    .max(20)
    .optional(),
  /** Bord in de stijl van Monday (zie src/lib/board-model.ts): de groepen zijn de keuzes van dit keuzeveld. */
  board: z
    .object({
      groupProperty: id,
      /** De datumkolom die als deadline telt (Mijn werk, herinneringen, verzetten). Zonder: zie statusDueProperty. */
      dueProperty: id.optional(),
      /** Kolombreedtes in pixels (R20), per veld-id; "title" is de kolom met de naam van het item. */
      widths: z.record(z.string().max(40), z.number().int().min(60).max(800)).optional(),
      /** Hoe een item op dit bord heet (2.1), bijvoorbeeld "campagne". Zonder: "item". */
      itemName: z.string().trim().min(1).max(30).optional(),
      /** Verplichte velden bij nieuwe items (1.60): een waarschuwing als ze leeg zijn, voor items gemaakt sinds `since`. */
      required: z.object({ columns: z.array(id).max(10), since: z.string().max(40) }).optional(),
    })
    .optional(),
  /**
   * Planning (fase 2b, zie src/lib/schedule-model.ts): rekenen in werkdagen (weekend en sluitingsdagen tellen niet),
   * een getalkolom met de wachttijd na wat een item op wacht, en een vinkjeskolom voor mijlpalen.
   */
  schedule: z
    .object({
      workdays: z.boolean().optional(),
      lagProperty: id.optional(),
      milestoneProperty: id.optional(),
    })
    .optional(),
});
export type DbSchema = z.infer<typeof dbSchemaSchema>;

export const boardRuleInput = z.object({
  targetType: z.enum(RULE_TARGETS),
  targetId: z.string().min(1).max(40),
  viewers: z.array(z.uuid()).max(200).nullable(),
  editors: z.array(z.uuid()).max(200).nullable(),
});
