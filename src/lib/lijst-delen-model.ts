/** Hele notitielijsten delen: de vorm, zonder database, zodat het ook in de browser en in tests draait. */
import { isGedeeldMetMij, type NoteItem } from "./notes-model";

/** Nooit volledige toegang: verwijderen en verder delen blijft bij de eigenaar van de lijst. */
export const LIJST_LEVELS = ["read", "comment", "edit"] as const;
export type LijstLevel = (typeof LIJST_LEVELS)[number];

/** Met wie een lijst gedeeld is: een collega (met id, voor de foto) of een team (zonder). */
export interface Ontvanger {
  id: string | null;
  name: string;
  level: LijstLevel;
}

const GEDEELD = "gedeeld:";
/** Een lijst van een collega als keuze op het scherm Notities en in de URL (?lijst=). */
export const gedeeldeLijstKey = (databaseId: string, optionId: string) => `${GEDEELD}${databaseId}:${optionId}`;
export const isGedeeldeLijst = (key: string) => key.startsWith(GEDEELD);

/**
 * Je eigen notitie met iedereen die meeleest: los gedeeld, en via de lijst waar hij nu in staat. In de browser berekend,
 * zodat het teken meteen klopt als je een notitie in een gedeelde lijst zet of eruit haalt.
 */
export function metLijst(item: NoteItem, lijsten: Record<string, Ontvanger[]> | undefined): NoteItem {
  const via = !isGedeeldMetMij(item) && item.source === "notes" && item.listId ? lijsten?.[item.listId] : undefined;
  if (!via?.length) return item;
  const los = item.sharedPeople ?? (item.sharedWith ?? []).map((name) => ({ id: null, name }));
  const erbij = via.filter((v) => !los.some((p) => (v.id ? p.id === v.id : p.name === v.name)));
  if (!erbij.length) return item;
  const samen = [...los, ...erbij.map(({ id, name }) => ({ id, name }))];
  return { ...item, sharedWith: samen.map((p) => p.name), sharedPeople: samen };
}

/** Wie een notitie erbij krijgt als hij van de ene naar de andere lijst gaat, en wie hem kwijtraakt. */
export function verschilInLezers(lijsten: Record<string, Ontvanger[]> | undefined, van: string | null, naar: string | null, los: { id: string | null; name: string }[] = []) {
  const oud = (van && lijsten?.[van]) || [];
  const nieuw = (naar && lijsten?.[naar]) || [];
  const zelfde = (a: { id: string | null; name: string }, b: { id: string | null; name: string }) => (a.id ? a.id === b.id : a.name === b.name);
  return {
    erbij: nieuw.filter((n) => ![...oud, ...los].some((o) => zelfde(o, n))).map((n) => n.name),
    eraf: oud.filter((o) => ![...nieuw, ...los].some((n) => zelfde(o, n))).map((o) => o.name),
  };
}
