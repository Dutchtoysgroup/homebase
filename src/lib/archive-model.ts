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
