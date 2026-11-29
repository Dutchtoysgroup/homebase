import { useId } from "react";

/**
 * Het Homebase-logo: een h en een b met een huisje als opening ertussen.
 *
 * Het huisje is het pijltje uit het logo van EXIT Toys: daar is de ruimte tussen de E en de X een pijl naar
 * rechts, met een brede punt en het middelste armpje van de E erin. Zet je die pijl rechtop, dan is het een
 * huisje: de punt is het dak (breder dan de muren, met platte dakranden), het armpje is de deur. Zelfde dakhoek
 * en verhouding dak/muur als bij EXIT (dak 1,64x de muurbreedte, hoogte 0,42x de dakbreedte).
 *
 * Gebruikt `currentColor`, zodat het in licht en donker thema meekleurt.
 * `animated`: de opbouw-animatie op het inlogscherm. De EXIT-pijl komt binnen, draait een kwartslag omhoog en
 * wordt het huisje; de h en de b groeien eromheen, en het dichte huisje wordt een opening, zoals bij EXIT.
 * Stopt bij "minder beweging". Losse bestanden: public/homebase-logo-animated.svg en src/app/icon.svg.
 */
export const HOUSE_PATH = "M290 440 L405 536 L360 536 V780 H220 V536 L175 536 Z";

export function HomebaseMark({ size = 28, animated = false, title = "Homebase" }: { size?: number; animated?: boolean; title?: string }) {
  const mask = `hb-cut-${useId().replace(/:/g, "")}`;
  const a = (cls: string) => (animated ? `hb-p hb-${cls}` : undefined);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="40 0 800 800"
      width={size}
      height={size}
      className="hb-mark"
      overflow="visible"
      {...(title ? { role: "img", "aria-label": title } : { "aria-hidden": true })}
    >
      {title && <title>{title}</title>}
      <defs>
        <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width="880" height="800">
          <rect x="0" y="0" width="880" height="800" fill="#fff" />
          <path d={HOUSE_PATH} fill="#000" />
          <path d="M500 480 C530 465 560 460 590 460 C640 460 660 500 660 550 C660 610 635 645 590 645 C560 645 530 640 500 630 Z" fill="#000" />
        </mask>
      </defs>
      <g mask={`url(#${mask})`} fill="currentColor">
        <rect className={a("stem-l")} x="80" y="20" width="140" height="760" />
        <path className={a("bridge")} d="M200 340 C250 290 310 262 380 258 V600 H200 Z" />
        <rect className={a("stem-r")} x="360" y="20" width="140" height="760" />
        <path className={a("bowl")} d="M480 430 C530 360 590 320 650 320 C745 320 800 410 800 550 C800 700 740 780 640 780 H480 Z" />
      </g>
      <rect className={a("door")} x="268" y="700" width="44" height="80" fill="currentColor" />
      {/* De EXIT-pijl die het huisje wordt; alleen zichtbaar tijdens de animatie. */}
      {animated && <path className="hb-p hb-seed" d={HOUSE_PATH} />}
    </svg>
  );
}
