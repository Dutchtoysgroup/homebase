import { loginMicrosoft } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { t } from "@/lib/teksten";
import { MicrosoftLogo } from "@/components/MicrosoftLogo";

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
