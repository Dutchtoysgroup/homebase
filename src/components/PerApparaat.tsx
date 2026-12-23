/**
 * Dezelfde uitleg, met andere woorden op een touchscherm: daar zijn geen toetsen en is er niets om aan te wijzen. Zonder
 * `touch` is de tekst overal gelijk. Op CSS (pointer: coarse), zodat de server niet hoeft te raden.
 */
export function PerApparaat({ muis, touch }: { muis: string; touch?: string }) {
  if (touch === undefined || touch === muis) return <>{muis}</>;
  return <><span className="alleen-muis">{muis}</span><span className="alleen-touch">{touch}</span></>;
}
