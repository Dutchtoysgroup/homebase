/**
 * Het itempaneel in de geschiedenis van de browser (MOB-16). Openen zet een stap in de geschiedenis, zodat Terug het
 * paneel sluit. Sluiten met de X gaat daarom ook echt terug: anders blijft er een stap over waarbij Terug niets doet.
 * Dat kan alleen als het paneel die stap zelf zette en er intussen niets anders aan de pagina veranderde (een andere
 * weergave bijvoorbeeld); in alle andere gevallen, zoals een gedeelde link, gaat alleen `?item=` uit het adres.
 */

/** Staat bij elke stap die het paneel zette: het adres eronder, en hoeveel stappen dat terug is. */
export interface ItemStap {
  onder: string;
  terug: number;
}

/** Het adres zonder het open item. */
export function zonderItem(href: string): string {
  const url = new URL(href);
  url.searchParams.delete("item");
  url.searchParams.delete("tab");
  return url.pathname + url.search;
}

const heeftItem = (href: string) => new URL(href).searchParams.has("item");
const geldig = (href: string, stap: ItemStap | null) => (stap && stap.onder === zonderItem(href) ? stap : null);

/** De stap die bij het openen van een item hoort. `nu`: die van het adres waar je bent, als daar al een paneel open staat. */
export function volgendeStap(href: string, nu: ItemStap | null): ItemStap | null {
  if (!heeftItem(href)) return { onder: zonderItem(href), terug: 1 };
  const al = geldig(href, nu);
  // Een paneel uit een gedeelde link: daaronder zit geen pagina van ons.
  return al && { ...al, terug: al.terug + 1 };
}

/** Hoeveel stappen terug sluiten is; 0 = alleen het item uit het adres halen. */
export const stappenTerug = (href: string, nu: ItemStap | null): number => (heeftItem(href) ? (geldig(href, nu)?.terug ?? 0) : 0);

// --- In de browser ------------------------------------------------------------------------------------------------

const SLEUTEL = "hbItem";
// Next schrijft bij een verversing zijn eigen gegevens over de onze heen; daarom ook hier, bij het adres waar hij bij hoort.
let onthouden: { href: string; stap: ItemStap | null } | null = null;

function huidig(): ItemStap | null {
  const state = window.history.state as Record<string, unknown> | null;
  const stap = state?.[SLEUTEL] as ItemStap | undefined;
  if (stap && typeof stap.onder === "string" && Number.isInteger(stap.terug)) return stap;
  return onthouden?.href === window.location.href ? onthouden.stap : null;
}

function schrijf(hoe: "pushState" | "replaceState", url: URL, stap: ItemStap | null) {
  // Zonder de sleutels van Next: dan neemt zijn router het nieuwe adres over.
  window.history[hoe](stap ? { [SLEUTEL]: stap } : null, "", url);
  onthouden = { href: url.href, stap };
}

export function openInAdres(url: URL) {
  schrijf("pushState", url, volgendeStap(window.location.href, huidig()));
}

/** Zelfde stap, ander adres: een nieuw item krijgt zijn echte id. */
export function wisselInAdres(url: URL) {
  schrijf("replaceState", url, huidig());
}

export function sluitInAdres() {
  const n = stappenTerug(window.location.href, huidig());
  if (n > 0 && n < window.history.length) {
    // De browser zet bij teruggaan ook de scrollplek van toen terug; de pagina onder het paneel hoort te blijven staan.
    const { scrollX, scrollY } = window;
    const blijf = () => window.scrollTo(scrollX, scrollY);
    window.addEventListener("popstate", () => {
      blijf();
      requestAnimationFrame(blijf);
    }, { once: true });
    window.history.go(-n);
    return;
  }
  const url = new URL(window.location.href);
  url.searchParams.delete("item");
  url.searchParams.delete("tab");
  schrijf("replaceState", url, null);
}
