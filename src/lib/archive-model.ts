import { subitemProperty, type DbSchema, type Props } from "./db-model";

/**
 * Archief (1.60): regels die ook in de browser gelden. De bak voor losse items is de archiefgroep met de naam Archief;
 * een gearchiveerde groep met een andere naam is een groep die als geheel in het archief staat.
 */

export const ARCHIVE_GROUP_NAME = "Archief";

export const isArchiveBin = (o: { name: string; archive?: boolean } | undefined | null) =>
  Boolean(o?.archive) && o!.name.trim().toLowerCase() === ARCHIVE_GROUP_NAME.toLowerCase();

/** De maand (jjjj-mm, Nederlandse tijd) waarin iets gearchiveerd is, of "" als dat onbekend is. */
export function archiveMonth(at: string | null): string {
  if (!at) return "";
  return new Date(at).toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" }).slice(0, 7);
}

/**
 * Welke van deze rijen van één bord staan in het archief (1.64)? Zoals op het bord (groupResolver): een subitem hoort
 * bij de groep van zijn hoofditem, als dat hoofditem tussen `rows` staat; anders telt de eigen groep. Geef dus alle
 * rijen van het bord mee als je subitems goed wilt hebben.
 */
export function archivedRowsOf(schema: DbSchema, databaseId: string, rows: { id: string; props: Props | null }[]): Set<string> {
  const gp = schema.board?.groupProperty;
  const archive = new Set((schema.properties.find((p) => p.id === gp)?.options ?? []).filter((o) => o.archive).map((o) => o.id));
  const out = new Set<string>();
  if (!gp || !archive.size) return out;
  const sub = subitemProperty(schema, databaseId);
  const byId = new Map(rows.map((r) => [r.id, r.props ?? {}]));
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  for (const r of rows) {
    const ref = sub ? r.props?.[sub.id] : null;
    const parent = Array.isArray(ref) && typeof ref[0] === "string" ? byId.get(ref[0]) : undefined;
    const group = str(parent?.[gp]) ?? str(r.props?.[gp]) ?? "";
    if (archive.has(group)) out.add(r.id);
  }
  return out;
}
