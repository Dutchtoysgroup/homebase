/**
 * De pure kant van de lijsttoetsen (docs/ux-visie.md 3.2, batch 4Q): welke regel actief wordt na een stap of nadat
 * een regel wegging. Geen React en geen DOM; het component geeft de volgorde zoals die op het scherm staat.
 */

/** Eén stap omhoog of omlaag. Zonder actieve regel begint j bovenaan en k onderaan; aan de rand blijft hij staan. */
export function stapIn(ids: readonly string[], actief: string | null, richting: 1 | -1): string | null {
  if (!ids.length) return null;
  const i = actief ? ids.indexOf(actief) : -1;
  if (i < 0) return richting === 1 ? ids[0] : ids[ids.length - 1];
  return ids[Math.min(ids.length - 1, Math.max(0, i + richting))];
}

/**
 * Welke regel de focus krijgt als `weg` niet meer op zijn plek staat (afgevinkt, naar een ander vak, gelezen onder
 * "Alleen ongelezen"). `voor` is de volgorde van daarvoor, `na` die van nu. Eerst de eerstvolgende regel die er nog
 * staat, anders de dichtstbijzijnde erboven, anders de eerste die er is. Alleen null als de lijst leeg is, zodat de
 * focus nooit op de pagina zelf valt.
 */
export function naWeghalen(voor: readonly string[], na: readonly string[], weg: string | null): string | null {
  const blijft = new Set(na);
  blijft.delete(weg ?? "");
  const i = weg ? voor.indexOf(weg) : -1;
  if (i >= 0) {
    for (let j = i + 1; j < voor.length; j++) if (blijft.has(voor[j])) return voor[j];
    for (let j = i - 1; j >= 0; j--) if (blijft.has(voor[j])) return voor[j];
  }
  return na.find((id) => id !== weg) ?? (weg && na.includes(weg) ? weg : null);
}
