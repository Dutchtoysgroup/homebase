import { columnFits, defaultsFromView, type Context, type DbSchema, type Property, type Props, type View } from "./db-model";
import { zoekPersonen, type Opties, type Persoon, type Regel } from "./invoer-model";
import { statusDueProperty } from "./notes-model";

/**
 * Een getypte regel op een bord (besluit 30): "Banner checken morgen @Nikki" vult de deadline- en de persoonskolom.
 * Alleen dag en persoon; een tijd telt alleen naast een dag en `!hoog` blijft tekst, want een bord heeft zijn eigen
 * kolommen daarvoor. Is er geen kolom die je mag invullen, dan blijft het woord ook tekst.
 */

/** De kolommen die een getypte dag en persoon invullen: van de items (niet de subitems) en niet op slot voor jou. */
export function invoerKolommen(schema: DbSchema, alleenLezen: ReadonlySet<string> = new Set()): { dag?: Property; persoon?: Property } {
  const mag = (p: Property) => columnFits(p, false) && !alleenLezen.has(p.id);
  const dag = statusDueProperty({ ...schema, properties: schema.properties.filter((p) => columnFits(p, false)) });
  return { dag: dag && mag(dag) ? dag : undefined, persoon: schema.properties.find((p) => p.type === "person" && mag(p)) };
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
  const wie = filter.persoon ?? (view.mine ? ctx.me : null);
  const { persoon } = invoerKolommen(schema, ro);
  if (wie && persoon && !props[persoon.id]) props[persoon.id] = [wie];
  return props;
}
