"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { addDatabaseOption, updateDatabaseRow } from "@/app/actions";
import { cleanValue, columnFits, isSubitemRow, newId, type Color, type DbSchema, type Option, type Props } from "@/lib/db-model";
import { Cell, type People } from "./cells";
import { DbExtProvider } from "./context";
import { announceRowsChanged } from "./useDatabase";
import type { RelatedDb } from "@/lib/db-compute";

const COLORS: Color[] = ["blue", "green", "orange", "pink", "purple", "yellow", "red", "brown", "gray"];

/** Eigenschappen bovenaan een rijpagina, zoals in Notion. */
export function RowProperties({
  rowId,
  databaseId,
  schema: initialSchema,
  props: initialProps,
  people,
  editable,
  readOnly = [],
  related = {},
  time = {},
  canCreateOptions = true,
}: {
  rowId: string;
  databaseId: string;
  schema: DbSchema;
  props: Props;
  people: People;
  editable: boolean;
  /** Bord: kolommen die je ziet maar niet mag aanpassen. */
  readOnly?: string[];
  /** Gekoppelde databases, voor relatievelden. */
  related?: Record<string, RelatedDb>;
  /** Tijdregistratie van deze rij. */
  time?: Record<string, import("@/lib/time-tracking").TimeTotals>;
  /** Nieuwe keuzes maken vanuit een cel (niet in een vergrendelde database zonder volledige toegang). */
  canCreateOptions?: boolean;
}) {
  const router = useRouter();
  const [schema, setSchema] = useState(initialSchema);
  const [props, setProps] = useState(initialProps);
  const [error, setError] = useState<string | null>(null);

  const change = (propertyId: string, value: Props[string]) => {
    const p = schema.properties.find((x) => x.id === propertyId);
    if (!p) return;
    setProps((cur) => ({ ...cur, [propertyId]: cleanValue(p, value) }));
    updateDatabaseRow(rowId, { props: { [propertyId]: value } }).then(announceRowsChanged, () => setError("Opslaan is niet gelukt. Herlaad de pagina en probeer het opnieuw."));
  };

  const createOption = (propertyId: string, name: string): Option | null => {
    const p = schema.properties.find((x) => x.id === propertyId);
    if (!p) return null;
    const option: Option = {
      id: newId("o"),
      name: name.trim(),
      color: COLORS[(p.options?.length ?? 0) % COLORS.length],
      ...(p.type === "status" ? { group: "todo" as const } : {}),
    };
    const next = { ...schema, properties: schema.properties.map((x) => (x.id === propertyId ? { ...x, options: [...(x.options ?? []), option] } : x)) };
    setSchema(next);
    addDatabaseOption(databaseId, propertyId, option)
      .then(setSchema)
      .catch(() => setError("De nieuwe keuze is niet opgeslagen."));
    return option;
  };

  if (!schema.properties.length) return null;
  return (
    <DbExtProvider value={{ databaseId, related, time, errors: {}, colorOf: () => null, schemaEditable: false, reload: () => router.refresh() }}>
    <dl className="row-props">
      {schema.properties.filter((p) => !(p.subitems && !(Array.isArray(props[p.id]) && (props[p.id] as unknown[]).length)) && columnFits(p, isSubitemRow(schema, props))).map((p) => (
        <div key={p.id} className="row-prop">
          <dt>{p.name}</dt>
          <dd>
            <Cell
              rowId={rowId}
              property={p}
              value={props[p.id] ?? null}
              people={people}
              editable={editable && !readOnly.includes(p.id)}
              onChange={(v) => change(p.id, v)}
              onCreateOption={canCreateOptions ? (name) => createOption(p.id, name) : undefined}
            />
          </dd>
        </div>
      ))}
      {error && <p className="db-error" role="alert">{error}</p>}
    </dl>
    </DbExtProvider>
  );
}
