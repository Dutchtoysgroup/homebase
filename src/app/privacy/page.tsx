import { acceptPrivacy } from "@/app/actions";
import { requireUser } from "@/lib/session";
import { Activity, ArrowRight, FolderOpen, History, KeyRound, Lock } from "lucide-react";
import { t } from "@/lib/teksten";
import { usageEnabled } from "@/lib/usage-model";
import { HomebaseMark } from "@/components/Logo";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Goed om te weten" };

export default async function PrivacyPage() {
  const user = await requireUser({ allowWithoutPrivacy: true });
  return (
    <main className="center">
      <div className="auth-card wide">
        <HomebaseMark size={40} title="" />
        <h2>Goed om te weten</h2>
        <p className="muted" style={{ margin: 0 }}>Hoi {user.name.split(" ")[0]}, welkom in Homebase. Voor je begint:</p>
        <ul>
          <li><Lock aria-hidden /><span>Je hebt een eigen privé-ruimte. Niemand anders ziet die, ook beheerders niet, tenzij jij iets deelt.</span></li>
          <li><KeyRound aria-hidden /><span>Zet hier <b>geen wachtwoorden of inloggegevens</b> neer. Gebruik daarvoor een wachtwoordmanager.</span></li>
          {usageEnabled() && <li><Activity aria-hidden /><span>{t("privacy.gebruik")}</span></li>}
          <li><History aria-hidden /><span>{t("privacy.zijbalk")}</span></li>
          <li><FolderOpen aria-hidden /><span>{t("privacy.bestandenEnTeams")}</span></li>
        </ul>
        <form action={acceptPrivacy}>
          <SubmitButton className="btn primary" style={{ width: "100%" }}>Begrepen, aan de slag <ArrowRight aria-hidden /></SubmitButton>
        </form>
      </div>
    </main>
  );
}
