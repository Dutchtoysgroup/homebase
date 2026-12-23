"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FlaskConical } from "lucide-react";
import { LABS_GEZIEN_COOKIE, labNaam, schrijfLabsGezien, type LabFlag } from "@/lib/labs-model";
import { writeUiCookie } from "@/lib/ui-prefs";
import { t } from "@/lib/teksten";

/**
 * Homebase Labs in de browser. De werkplek-layout leest één keer per verzoek welke functies voor jou aan staan en
 * geeft ze hier door; clientcode vraagt `useLab("inbox-naar-nul")`. Bij "Bekijk als" zijn het de flags van de
 * testgebruiker.
 */
const LabsContext = createContext<ReadonlySet<LabFlag>>(new Set());

/** Waar je tester van bent, en bij welke functies je de regel "Je doet mee aan Labs" op dit apparaat al zag. */
const TestContext = createContext<{ tester: ReadonlySet<LabFlag>; gezien: ReadonlySet<LabFlag> }>({ tester: new Set(), gezien: new Set() });

export function LabsProvider({ flags, tester, gezien, children }: { flags: LabFlag[]; tester: LabFlag[]; gezien: LabFlag[]; children: React.ReactNode }) {
  const set = useMemo(() => new Set(flags), [flags]);
  const test = useMemo(() => ({ tester: new Set(tester), gezien: new Set(gezien) }), [tester, gezien]);
  return (
    <LabsContext.Provider value={set}>
      <TestContext.Provider value={test}>{children}</TestContext.Provider>
    </LabsContext.Provider>
  );
}

/** Staat deze Labs-functie aan voor wie er nu kijkt? */
export function useLab(flag: LabFlag): boolean {
  return useContext(LabsContext).has(flag);
}

/** Alle Labs-functies die aan staan. */
export function useLabs(): ReadonlySet<LabFlag> {
  return useContext(LabsContext);
}

/**
 * Klein label "Labs" naast de kop van een Labs-functie (besluit 37), zodat collega's snappen waarom schermen verschillen.
 * Alleen voor testers: heeft iedereen de functie, dan is het geen test meer en staat er niets.
 */
export function LabsLabel({ flag }: { flag: LabFlag }) {
  if (!useContext(TestContext).tester.has(flag)) return null;
  return (
    <span className="tag" title={t("labs.labelUitleg")}>
      <FlaskConical aria-hidden /> {t("labs.label")}
    </span>
  );
}

/** Wat er sinds het laden van de app al in beeld was (de cookie telt pas bij het volgende laden mee). */
const getoond = new Set<LabFlag>();
/** Functies waarvan de regel nu ergens staat: twee borden op één pagina geven samen één regel. */
const bezet = new Set<LabFlag>();

/**
 * "Je doet mee aan Labs: …", één keer per functie, op de plek waar die functie zit (hoofdstuk 5). Hij telt pas als
 * gezien wanneer hij echt in beeld was, en blijft dan staan tot je ergens anders heen gaat. Onthouden op dit apparaat.
 */
export function LabsRegel({ flag, className }: { flag: LabFlag; className?: string }) {
  const { tester, gezien } = useContext(TestContext);
  const pathname = usePathname();
  const [begin] = useState(pathname);
  const [toon, setToon] = useState(() => tester.has(flag) && !gezien.has(flag) && !getoond.has(flag));
  const ref = useRef<HTMLParagraphElement>(null);
  // De zijbalk blijft staan als je ergens anders heen gaat; de regel niet.
  const weg = !toon || (pathname !== begin && getoond.has(flag));
  useLayoutEffect(() => {
    if (weg) return;
    if (bezet.has(flag)) return setToon(false);
    bezet.add(flag);
    return () => void bezet.delete(flag);
  }, [weg, flag]);
  useEffect(() => {
    if (weg || !ref.current) return;
    const o = new IntersectionObserver((x) => {
      if (!x.some((e) => e.isIntersecting)) return;
      o.disconnect();
      getoond.add(flag);
      writeUiCookie(LABS_GEZIEN_COOKIE, schrijfLabsGezien([...gezien, ...getoond]));
    });
    o.observe(ref.current);
    return () => o.disconnect();
  }, [weg, flag, gezien]);
  if (weg) return null;
  return (
    <p ref={ref} className={"labs-regel" + (className ? ` ${className}` : "")}>
      <FlaskConical aria-hidden />
      <span>{t("labs.regel", { naam: labNaam(flag) })} <Link href="/instellingen#labs">{t("labs.regelLink")}</Link></span>
    </p>
  );
}
