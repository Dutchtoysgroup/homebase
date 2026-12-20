import { canSeeRow, type BoardPerms } from "./board-model";
import { isSubitemRow, schemaForLevel, statusGroupOf, type DbSchema, type Props } from "./db-model";
import { statusDueProperty } from "./notes-model";
import { isTeLaat } from "./te-laat";

/**
 * Het scherm Borden: per bord een paar getallen. Alleen items (geen subitems), niet in een archiefgroep, en alleen
 * wat jij mag zien (ook geen afgeschermde kolommen). Open = status niet klaar of gesloten (zonder statuskolom telt alles als open).
 */
export interface BoardStats {
  items: number;
  open: number;
  late: number;
  mine: number;
}

export function boardStats(schema: DbSchema, rows: { props: Props | null }[], perms: BoardPerms, me: string, today: string): BoardStats {
  // Afgeschermde kolommen tellen niet mee: anders verraden de getallen wat je niet mag zien.
  const visible = schemaForLevel(schema, false);
  const top = { ...visible, properties: visible.properties.filter((p) => !perms.hiddenColumns.has(p.id)) };
  const gp = schema.board ? schema.properties.find((p) => p.id === schema.board!.groupProperty) : undefined;
  const archived = new Set((gp?.options ?? []).filter((o) => o.archive).map((o) => o.id));
  const status = top.properties.find((p) => p.type === "status");
  const due = statusDueProperty(top);
  const people = top.properties.filter((p) => p.type === "person");
  const out: BoardStats = { items: 0, open: 0, late: 0, mine: 0 };
  for (const r of rows) {
    const props = r.props ?? {};
    if (isSubitemRow(schema, props) || !canSeeRow(schema, perms, props)) continue;
    if (gp && archived.has(props[gp.id] as string)) continue;
    out.items++;
    const group = status ? statusGroupOf(status, props[status.id] ?? null) : null;
    if (group === "done" || group === "closed") continue;
    out.open++;
    // Eén telregel met de kop van een bordgroep (src/lib/te-laat.ts): bij een looptijd telt de einddatum.
    if (due && isTeLaat(props[due.id], today)) out.late++;
    if (people.some((p) => Array.isArray(props[p.id]) && (props[p.id] as string[]).includes(me))) out.mine++;
  }
  return out;
}
