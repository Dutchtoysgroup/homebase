"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Info, X } from "lucide-react";
import { MicrosoftLogin } from "@/components/MicrosoftLogin";
import { t } from "@/lib/teksten";

const WEG_KEY = "homebase:oude-login-weg";

/**
 * Melding over de oude inlogroute (src/lib/oude-login.ts): rustige info-balk met de knop "Inloggen met Microsoft".
 * Wegklikken geldt voor deze sessie van de browser (sessionStorage). Of hij getoond moet worden (route en datum)
 * beslist de server; zonder Microsoft-login (`knop` uit) staat alleen de tekst er.
 */
export function OudeLoginMelding({ dag, datum, knop, vast }: { dag: string; datum: string; knop: boolean; vast?: boolean }) {
  const [weg, setWeg] = useState(true); // eerst verborgen, zodat hij na wegklikken niet even opflitst
  const pathname = usePathname();
  const params = useSearchParams();

  useEffect(() => {
    if (vast) return setWeg(false);
    try {
      setWeg(sessionStorage.getItem(WEG_KEY) === "1");
    } catch {
      setWeg(false);
    }
  }, [vast]);

  if (weg) return null;
  // Terug naar deze pagina na het inloggen; op de inlogpagina zelf naar waar je heen wilde (?next=).
  const query = params.toString();
  const hier = pathname === "/login" ? params.get("next") : `${pathname}${query ? `?${query}` : ""}`;

  return (
    <div className="banner info oude-login" role="status">
      <Info aria-hidden />
      <p className="grow">
        <strong>{t("oudeLogin.titel")}</strong> {t("oudeLogin.tekst", { dag, datum })}
      </p>
      {knop && <MicrosoftLogin next={hier} className="btn small primary" />}
      {!vast && (
        <button
          type="button"
          className="btn small ghost icon"
          aria-label={t("oudeLogin.sluiten")}
          onClick={() => {
            try {
              sessionStorage.setItem(WEG_KEY, "1");
            } catch {
              /* privévenster: dan alleen voor deze pagina */
            }
            setWeg(true);
          }}
        >
          <X aria-hidden />
        </button>
      )}
    </div>
  );
}
