import { columnFits, defaultsFromView, type Context, type DbSchema, type Property, type Props, type Row, type View } from "./db-model";
import { zoekPersonen, type Opties, type Persoon, type Regel } from "./invoer-model";
import { statusDueProperty } from "./notes-model";
import { stableKey } from "./optimistisch";

/**
 * Een getypte regel op een bord (besluit 30): "Banner checken morgen @Nikita" vult de deadline- en de persoonskolom.
 * Alleen dag en persoon; een tijd telt alleen naast een dag en `!hoog` blijft tekst, want een bord heeft zijn eigen
 * kolommen daarvoor. Is er geen kolom die je mag invullen, dan blijft het woord ook tekst.
 */

/** De kolommen die een getypte dag en persoon invullen: van de items (of met `subitem` de subitems) en niet op slot voor jou. */
export function invoerKolommen(schema: DbSchema, alleenLezen: ReadonlySet<string> = new Set(), subitem = false): { dag?: Property; persoon?: Property } {
  const mag = (p: Property) => columnFits(p, subitem) && !alleenLezen.has(p.id);
  const dag = statusDueProperty({ ...schema, properties: schema.properties.filter((p) => columnFits(p, subitem)) });
  // De eerste persoonskolom. Is die op slot, dan niet stilletjes de volgende (bijvoorbeeld de controleur).
  const persoon = schema.properties.find((p) => p.type === "person" && columnFits(p, subitem));
  return { dag: dag && mag(dag) ? dag : undefined, persoon: persoon && mag(persoon) ? persoon : undefined };
}

export const bordOpties = (kolommen: { dag?: Property; persoon?: Property }, personen: Persoon[]): Opties => ({
  datum: Boolean(kolommen.dag),
  tijd: "metDag",
  herhaling: false,
  prioriteit: false,
  zoekers: kolommen.persoon && personen.length ? [zoekPersonen(personen)] : [],
});

/** Wat er getypt is, als waarden voor het nieuwe item. */
export function waardenUit(regel: Regel, kolommen: { dag?: Property; persoon?: Property }): Props {
  const props: Props = {};
  if (regel.deadline && kolommen.dag) props[kolommen.dag.id] = { start: regel.deadline };
  if (regel.personen.length && kolommen.persoon) props[kolommen.persoon.id] = regel.personen;
  return props;
}

/**
 * De standaard uit wat je nu ziet: de filters van de weergave, "Mijn items" (jij) en het Persoon-filter. Zo verdwijnt
 * een nieuw item niet meteen achter je eigen filter. Kolommen op slot blijven leeg. De groep en wat je typt gaan voor.
 */
export function standaardUitFilter(view: View, schema: DbSchema, ctx: Context, filter: { persoon?: string | null; alleenLezen?: ReadonlySet<string> } = {}): Props {
  const ro = filter.alleenLezen ?? new Set<string>();
  const props = defaultsFromView(view, schema, ctx);
  for (const id of Object.keys(props)) {
    const kolom = schema.properties.find((p) => p.id === id);
    if (ro.has(id) || !kolom || !columnFits(kolom, false)) delete props[id];
  }
  // Staan beide aan, dan horen beide erbij: alleen zo past het item in wat je ziet.
  const wie = [...new Set([view.mine ? ctx.me : null, filter.persoon].filter((x): x is string => Boolean(x)))];
  const { persoon } = invoerKolommen(schema, ro);
  if (wie.length && persoon && !props[persoon.id]) props[persoon.id] = wie;
  return props;
}

/**
 * De regels op het scherm met wat je net toevoegde (besluit 29): een item dat niet in je filter past, blijft staan tot
 * je wegklikt. `boven`: bovenaan zijn groep, ook als de weergave sorteert. `buiten`: welke er buiten je filter vallen.
 */
export function metVast(passend: Row[], alle: Row[], vast: { key: string; boven: boolean }[]): { visible: Row[]; buiten: ReadonlySet<string> } {
  if (!vast.length) return { visible: passend, buiten: NIETS };
  const zichtbaar = new Set(passend.map((r) => stableKey(r.id)));
  const rijen = new Map(alle.map((r) => [stableKey(r.id), r]));
  // De laatste "+ Nieuw item" bovenaan.
  const boven = vast.filter((v) => v.boven && rijen.has(v.key)).reverse();
  const eerst = new Set(boven.map((v) => v.key));
  const buiten = new Set(vast.filter((v) => rijen.has(v.key) && !zichtbaar.has(v.key)).map((v) => v.key));
  if (!boven.length && !buiten.size) return { visible: passend, buiten };
  return {
    visible: [
      ...boven.map((v) => rijen.get(v.key)!),
      ...passend.filter((r) => !eerst.has(stableKey(r.id))),
      ...vast.filter((v) => !v.boven && buiten.has(v.key)).map((v) => rijen.get(v.key)!),
    ],
    buiten,
  };
}
const NIETS: ReadonlySet<string> = new Set();
