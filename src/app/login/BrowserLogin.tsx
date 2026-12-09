"use client";

import { useEffect, useState, type ReactNode } from "react";
import { desktop } from "@/lib/desktop-client";
import { MicrosoftLogo } from "@/components/MicrosoftLogin";

/**
 * Inloggen in de desktop-app (1.5.0 en nieuwer): via de gewone browser, waar je meestal al bent ingelogd. Zie
 * src/lib/desktop-login.ts. Oudere apps hebben homebaseDesktop.loginInBrowser niet; die krijgen gewoon het
 * inlogscherm in het venster (children), net als wie hier kiest voor "in dit venster inloggen".
 *
 * Bewust geen automatisch openen: na uitloggen zou de browser (nog ingelogd) je meteen weer inloggen.
 */
export function BrowserLogin({ children, microsoft }: { children: ReactNode; microsoft?: string | null }) {
  const [vorm, setVorm] = useState<"browser" | "venster">("browser");
  const [status, setStatus] = useState<"klaar" | "wachten" | "fout">("klaar");

  useEffect(() => {
    if (!desktop()?.loginInBrowser) setVorm("venster");
  }, []);

  if (vorm === "venster") return <>{children}</>;

  // via "microsoft": de browser gaat meteen naar de aanmelding van Microsoft (apps vanaf 1.49.0; oudere apps negeren
  // het en tonen in de browser het gewone inlogscherm, met dezelfde knop).
  async function open(via?: "microsoft") {
    const app = desktop();
    if (!app?.loginInBrowser) return setVorm("venster");
    try {
      const r = await app.loginInBrowser(via ? { via } : undefined);
      setStatus(r.ok ? "wachten" : "fout");
    } catch {
      setStatus("fout");
    }
  }

  return (
    <>
      {status === "wachten" ? (
        <div className="banner" role="status">
          Ga naar je browser om verder te gaan. Ben je daar al ingelogd, dan gaat het vanzelf; daarna kom je hier terug.
        </div>
      ) : (
        <p className="muted" style={{ margin: 0 }}>
          Je logt in via je gewone browser. Ben je daar al ingelogd in Homebase, dan ben je meteen binnen.
        </p>
      )}
      {status === "fout" && <div className="banner error" role="alert">De browser kon niet worden geopend. Probeer het opnieuw of log hieronder in dit venster in.</div>}
      {microsoft && status !== "wachten" && (
        <button type="button" className="btn primary" style={{ width: "100%" }} onClick={() => void open("microsoft")}>
          <MicrosoftLogo />
          {microsoft}
        </button>
      )}
      <button
        type="button"
        className={status === "wachten" || microsoft ? "btn" : "btn primary"}
        style={{ width: "100%" }}
        onClick={() => void open()}
      >
        {status === "wachten" ? "Browser opnieuw openen" : "Inloggen in je browser"}
      </button>
      <button type="button" className="btn ghost" style={{ width: "100%" }} onClick={() => setVorm("venster")}>
        Liever hier in het venster inloggen
      </button>
    </>
  );
}
