import { isComputed, isDeadlineColumn, isFileValue, PROPERTY_TYPE_LABELS, textTooLong, validDate, type DbSchema, type Props, type PropValue } from "@/lib/db-model";
import { formatId, readable, type ComputeContext } from "@/lib/db-compute";

/**
 * Vertaalt rijwaarden uit de API naar wat de database opslaat, en terug naar iets leesbaars.
 *
 * In de app kiest iemand opties uit een lijst; via de API zou je de interne id's moeten kennen. Daarom mag een veld
 * hier ook op naam, een optie op naam, een persoon op e-mail of naam, en een datum als "2026-12-03". Wat niet te
 * vertalen is, geeft een fout in plaats van stil leeg te worden (de app zelf maakt ongeldige waarden leeg).
 */

export class PropError extends Error {}

type Person = { id: string; name: string; email?: string };
/** Rijen per gekoppelde database (voor relaties op titel). */
type RelatedRows = Record<string, { id: string; title: string }[]>;

const norm = (s: string) => s.trim().toLowerCase();

export function inputProperty(schema: DbSchema, key: string) {
  const name = norm(key);
  return schema.properties.find(p => p.id === key) ?? schema.properties.find(p => norm(p.name) === name);
}

export function resolveProps(schema: DbSchema, input: Record<string, unknown>, people: Person[], related: RelatedRows = {}): Props {
  const out: Props = {};
  for (const [key, raw] of Object.entries(input)) {
    const prop = inputProperty(schema, key);
    if (!prop) throw new PropError(`Onbekende kolom "${key}". Kolommen: ${schema.properties.map((p) => p.name).join(", ")}.`);
    if (isComputed(prop.type)) throw new PropError(`"${prop.name}" (${PROPERTY_TYPE_LABELS[prop.type]}) rekent Homebase zelf uit; die kun je niet invullen.`);
    out[prop.id] = resolveValue(prop, raw, people, related);
  }
  return out;
}

function resolveValue(prop: DbSchema["properties"][number], raw: unknown, people: Person[], related: RelatedRows): PropValue {
  if (raw === null) return prop.type === "multiSelect" || prop.type === "person" ? [] : prop.type === "checkbox" ? false : null;
  const option = (v: unknown) => {
    if (typeof v !== "string") throw new PropError(`Kolom "${prop.name}" verwacht een optie (tekst).`);
    const o = (prop.options ?? []).find((x) => x.id === v) ?? (prop.options ?? []).find((x) => norm(x.name) === norm(v));
    if (!o) {
      const names = (prop.options ?? []).map((x) => x.name).join(", ") || "(nog geen opties)";
      throw new PropError(`"${v}" is geen optie van "${prop.name}". Opties: ${names}. Voeg hem eerst toe met add_database_option.`);
    }
    return o.id;
  };
  const person = (v: unknown) => {
    if (typeof v !== "string") throw new PropError(`Kolom "${prop.name}" verwacht personen (id, e-mail of naam).`);
    const p = people.find((x) => x.id === v) ?? people.find((x) => x.email && norm(x.email) === norm(v)) ?? people.find((x) => norm(x.name) === norm(v));
    if (!p) throw new PropError(`Collega "${v}" niet gevonden voor "${prop.name}".`);
    return p.id;
  };
  switch (prop.type) {
    case "text":
    case "url":
    case "phone":
    case "email":
    case "place":
      if (typeof raw !== "string") throw new PropError(`Kolom "${prop.name}" verwacht tekst.`);
      {
        const tooLong = textTooLong(prop, raw);
        if (tooLong) throw new PropError(tooLong);
      }
      return raw;
    case "relation": {
      const rows = (prop.relation && related[prop.relation.databaseId]) || [];
      return [
        ...new Set(
          (Array.isArray(raw) ? raw : [raw]).map((v) => {
            if (typeof v !== "string") throw new PropError(`Kolom "${prop.name}" verwacht items (id of titel).`);
            const r = rows.find((x) => x.id === v) ?? rows.find((x) => norm(x.title) === norm(v));
            if (!r) throw new PropError(`Item "${v}" niet gevonden in het gekoppelde bord van "${prop.name}".`);
            return r.id;
          }),
        ),
      ];
    }
    case "files": {
      // Uploaden kan alleen in de app; via de API bestaande verwijzingen ("bestand-id/naam"), https-links (bv. Box, R43)
      // of leegmaken.
      const list = (Array.isArray(raw) ? raw : [raw]).filter((v) => v !== null && v !== "");
      const bad = list.find((v) => !isFileValue(v));
      if (bad !== undefined) throw new PropError(`Kolom "${prop.name}" verwacht bestanden ("bestand-id/naam") of https-links, niet ${JSON.stringify(bad).slice(0, 80)}.`);
      return list as string[];
    }
    case "timeTracking":
    case "rollup":
    case "formula":
    case "id":
    case "createdTime":
    case "lastEditedTime":
    case "completedTime":
    case "createdBy":
    case "lastEditedBy":
      throw new PropError(`"${prop.name}" rekent Homebase zelf uit.`);
    case "number":
      if (typeof raw !== "number" || !Number.isFinite(raw)) throw new PropError(`Kolom "${prop.name}" verwacht een getal.`);
      return raw;
    case "checkbox":
      if (typeof raw !== "boolean") throw new PropError(`Kolom "${prop.name}" verwacht true of false.`);
      return raw;
    case "select":
    case "status":
      return option(raw);
    case "multiSelect":
      return [...new Set((Array.isArray(raw) ? raw : [raw]).map(option))];
    case "person":
      return [...new Set((Array.isArray(raw) ? raw : [raw]).map(person))];
    case "date": {
      const v = typeof raw === "string" ? { start: raw } : (raw as { start?: unknown; end?: unknown });
      // Ook een datum die niet bestaat (31 februari, 25:00) weigeren, met een melding in plaats van stil leeg laten.
      if (!v || !validDate(v.start)) throw new PropError(`Kolom "${prop.name}" verwacht een bestaande datum als "2026-12-03" of "2026-12-03T10:00".`);
      if (v.end !== undefined && v.end !== null && !validDate(v.end)) throw new PropError(`Einddatum van "${prop.name}" klopt niet.`);
      if (typeof v.end === "string" && v.end.slice(0, 10) < (v.start as string).slice(0, 10)) throw new PropError(`De einddatum van "${prop.name}" ligt vóór het begin.`);
      if (typeof v.end === "string" && v.end !== v.start && isDeadlineColumn(prop)) throw new PropError(`"${prop.name}" is een deadline en heeft dus één datum, geen begin en einde. Geef alleen de dag waarop het af moet zijn. Een periode hoort in een andere datumkolom.`);
      return v.end ? { start: v.start as string, end: v.end as string } : { start: v.start as string };
    }
  }
}

/** Rijwaarden met veld- en optienamen in plaats van id's, voor wie de rij leest (na computeRows). */
export function readableProps(schema: DbSchema, props: Props, ctx: ComputeContext): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const prop of schema.properties) {
    const v = props[prop.id];
    if (v === undefined) continue;
    out[prop.name] = prop.type === "id" ? formatId(prop, v) : readable(prop, v, ctx);
  }
  return out;
}
