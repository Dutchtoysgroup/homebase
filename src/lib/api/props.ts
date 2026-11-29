import type { DbSchema, Props, PropValue } from "@/lib/db-model";

/**
 * Vertaalt rijwaarden uit de API naar wat de database opslaat, en terug naar iets leesbaars.
 *
 * In de app kiest iemand opties uit een lijst; via de API zou je de interne id's moeten kennen. Daarom mag een veld
 * hier ook op naam, een optie op naam, een persoon op e-mail of naam, en een datum als "2026-12-03". Wat niet te
 * vertalen is, geeft een fout in plaats van stil leeg te worden (de app zelf maakt ongeldige waarden leeg).
 */

export class PropError extends Error {}

type Person = { id: string; name: string; email?: string };

const norm = (s: string) => s.trim().toLowerCase();

export function resolveProps(schema: DbSchema, input: Record<string, unknown>, people: Person[]): Props {
  const out: Props = {};
  for (const [key, raw] of Object.entries(input)) {
    const prop = schema.properties.find((p) => p.id === key) ?? schema.properties.find((p) => norm(p.name) === norm(key));
    if (!prop) throw new PropError(`Onbekend veld "${key}". Velden: ${schema.properties.map((p) => p.name).join(", ")}.`);
    out[prop.id] = resolveValue(prop, raw, people);
  }
  return out;
}

function resolveValue(prop: DbSchema["properties"][number], raw: unknown, people: Person[]): PropValue {
  if (raw === null) return prop.type === "multiSelect" || prop.type === "person" ? [] : prop.type === "checkbox" ? false : null;
  const option = (v: unknown) => {
    if (typeof v !== "string") throw new PropError(`Veld "${prop.name}" verwacht een optie (tekst).`);
    const o = (prop.options ?? []).find((x) => x.id === v) ?? (prop.options ?? []).find((x) => norm(x.name) === norm(v));
    if (!o) {
      const names = (prop.options ?? []).map((x) => x.name).join(", ") || "(nog geen opties)";
      throw new PropError(`"${v}" is geen optie van "${prop.name}". Opties: ${names}. Voeg hem eerst toe met add_database_option.`);
    }
    return o.id;
  };
  const person = (v: unknown) => {
    if (typeof v !== "string") throw new PropError(`Veld "${prop.name}" verwacht personen (id, e-mail of naam).`);
    const p = people.find((x) => x.id === v) ?? people.find((x) => x.email && norm(x.email) === norm(v)) ?? people.find((x) => norm(x.name) === norm(v));
    if (!p) throw new PropError(`Collega "${v}" niet gevonden voor "${prop.name}".`);
    return p.id;
  };
  switch (prop.type) {
    case "text":
    case "url":
      if (typeof raw !== "string") throw new PropError(`Veld "${prop.name}" verwacht tekst.`);
      return raw.slice(0, 5000);
    case "number":
      if (typeof raw !== "number" || !Number.isFinite(raw)) throw new PropError(`Veld "${prop.name}" verwacht een getal.`);
      return raw;
    case "checkbox":
      if (typeof raw !== "boolean") throw new PropError(`Veld "${prop.name}" verwacht true of false.`);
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
      const ok = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(s);
      if (!v || !ok(v.start)) throw new PropError(`Veld "${prop.name}" verwacht een datum als "2026-12-03" of "2026-12-03T10:00".`);
      if (v.end !== undefined && v.end !== null && !ok(v.end)) throw new PropError(`Einddatum van "${prop.name}" klopt niet.`);
      return v.end ? { start: v.start as string, end: v.end as string } : { start: v.start as string };
    }
  }
}

/** Rijwaarden met veld- en optienamen in plaats van id's, voor wie de rij leest. */
export function readableProps(schema: DbSchema, props: Props, people: Person[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const prop of schema.properties) {
    const v = props[prop.id];
    if (v === undefined) continue;
    const optionName = (id: unknown) => (prop.options ?? []).find((o) => o.id === id)?.name ?? id;
    const personName = (id: unknown) => people.find((p) => p.id === id)?.name ?? id;
    out[prop.name] =
      prop.type === "select" || prop.type === "status"
        ? v === null ? null : optionName(v)
        : prop.type === "multiSelect"
          ? (Array.isArray(v) ? v : []).map(optionName)
          : prop.type === "person"
            ? (Array.isArray(v) ? v : []).map(personName)
            : v;
  }
  return out;
}
