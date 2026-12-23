/**
 * Hoeveel van het scherm onderaan achter het toetsenbord van een telefoon zit. Dat toetsenbord schuift over de pagina
 * heen, dus iets wat met `position: fixed` onderaan staat, verdwijnt erachter. De hoogte staat als `--toetsenbord` op
 * de pagina; zonder toetsenbord (of in een browser zonder visualViewport) is die 0 en verandert er niets.
 */

interface Beeld {
  height: number;
  offsetTop: number;
  scale: number;
}

/** Minder dan dit is een balk van de browser zelf, geen toetsenbord. */
const MIN = 100;

export function achterToetsenbord(hoogte: number, beeld: Beeld | null | undefined): number {
  // Ingezoomd is het zichtbare stuk ook kleiner, zonder toetsenbord.
  if (!beeld || beeld.scale > 1.05) return 0;
  const n = Math.round(hoogte - beeld.height - beeld.offsetTop);
  return n >= MIN ? n : 0;
}

/** Zet en volgt `--toetsenbord`. Geeft de functie om te stoppen. */
export function volgToetsenbord(): () => void {
  const beeld = window.visualViewport;
  if (!beeld) return () => {};
  const stijl = document.documentElement.style;
  let was = 0;
  const meet = () => {
    const n = achterToetsenbord(window.innerHeight, beeld);
    if (n === was) return;
    was = n;
    if (n) stijl.setProperty("--toetsenbord", `${n}px`);
    else stijl.removeProperty("--toetsenbord");
  };
  meet();
  beeld.addEventListener("resize", meet);
  beeld.addEventListener("scroll", meet);
  return () => {
    beeld.removeEventListener("resize", meet);
    beeld.removeEventListener("scroll", meet);
    stijl.removeProperty("--toetsenbord");
  };
}
