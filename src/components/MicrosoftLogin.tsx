import { loginMicrosoft } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { t } from "@/lib/teksten";

/** Het logo van Microsoft (vier vlakken), zoals Microsoft het voor aanmeldknoppen voorschrijft. */
export function MicrosoftLogo() {
  return (
    <svg viewBox="0 0 21 21" aria-hidden>
      <path fill="#f25022" d="M1 1h9v9H1z" />
      <path fill="#7fba00" d="M11 1h9v9h-9z" />
      <path fill="#00a4ef" d="M1 11h9v9H1z" />
      <path fill="#ffb900" d="M11 11h9v9h-9z" />
    </svg>
  );
}

/**
 * Knop "Inloggen met Microsoft" (Auth.js, provider microsoft-entra-id). `next` is waar je daarna heen gaat: de
 * huidige pagina, of /desktop/login?… als de desktop-app via de browser inlogt.
 */
export function MicrosoftLogin({ next, className = "btn primary", style }: { next?: string | null; className?: string; style?: React.CSSProperties }) {
  return (
    <form action={loginMicrosoft}>
      {next && <input type="hidden" name="next" value={next} />}
      <SubmitButton className={className} style={style}>
        <MicrosoftLogo />
        {t("login.microsoft")}
      </SubmitButton>
    </form>
  );
}
