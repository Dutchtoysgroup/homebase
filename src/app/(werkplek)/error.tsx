"use client";

import { useEffect } from "react";
import { RotateCcw } from "lucide-react";
import { isNewVersionError, reloadForNewVersion } from "@/lib/new-version";

/** Als een scherm niet laadt: in het Nederlands, met opnieuw proberen. De zijbalk blijft gewoon staan. */
export default function WerkplekError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Na een uitrol kent de server de acties van dit venster niet meer (bijvoorbeeld "nieuwe pagina"): herladen.
    if (isNewVersionError(error) && reloadForNewVersion()) return;
    console.error(error);
  }, [error]);
  return (
    <article className="page page-plain">
      <header className="page-head">
        <h1>Dit scherm laadt niet</h1>
        <p className="muted">
          Er ging iets mis. Probeer het opnieuw; lukt het dan nog niet, laad de pagina dan helemaal opnieuw.
          {error.digest && <> Foutcode: <code>{error.digest}</code></>}
        </p>
      </header>
      <div className="row">
        <button className="btn primary" type="button" onClick={reset}><RotateCcw aria-hidden /> Opnieuw proberen</button>
        <button className="btn" type="button" onClick={() => window.location.reload()}>Pagina herladen</button>
      </div>
    </article>
  );
}
