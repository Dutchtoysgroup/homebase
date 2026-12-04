import { newId, standardStatusOptions, type DbSchema, type Property, type PropertyType } from "@/lib/db-model";

/** Vaste waarden en kleine hulpjes van het bord (zonder React), gedeeld door de onderdelen in deze map. */

export const DRAG = "application/x-homebase-item";

/** Kolomtypes die je op een bord toevoegt, in de volgorde van Monday. */
export const COLUMN_TYPES: { type: PropertyType; label: string }[] = [
  { type: "status", label: "Status" },
  { type: "person", label: "Persoon" },
  { type: "date", label: "Datum" },
  { type: "text", label: "Tekst" },
  { type: "number", label: "Getal" },
  { type: "select", label: "Label" },
  { type: "checkbox", label: "Vinkje" },
  { type: "url", label: "Link" },
  { type: "email", label: "E-mail" },
  { type: "phone", label: "Telefoon" },
  { type: "files", label: "Bestanden" },
  { type: "timeTracking", label: "Tijdregistratie" },
];

export function newColumn(type: PropertyType, label: string): Property {
  const base: Property = { id: newId("p"), name: label, type };
  if (type === "status")
    return { ...base, options: standardStatusOptions() };
  if (type === "select") return { ...base, options: [] };
  return base;
}

/** Een kolom toevoegen of weghalen, en de weergaven (voor de tabel elders) netjes meenemen. */
export function withColumn(schema: DbSchema, col: Property): DbSchema {
  return {
    ...schema,
    properties: [...schema.properties, col],
    views: schema.views.map((v) => (v.visible ? { ...v, visible: [...v.visible, col.id] } : v)),
  };
}
