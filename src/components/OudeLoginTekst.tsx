import { Info } from "lucide-react";
import { t } from "@/lib/teksten";

/** De vaste melding op de inlogpagina heeft geen browsercode nodig. */
export function OudeLoginTekst({ dag, datum }: { dag: string; datum: string }) {
  return (
    <>
      <Info aria-hidden />
      <p className="grow">
        <strong>{t("oudeLogin.titel")}</strong> {t("oudeLogin.tekst", { dag, datum })}
      </p>
    </>
  );
}
