import { acceptPrivacy } from "@/app/actions";
import { requireUser } from "@/lib/session";
import { ArrowRight, Eye, FolderOpen, KeyRound, Lock } from "lucide-react";
import { HomebaseMark } from "@/components/Logo";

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
          <li><Lock aria-hidden /><span>Je hebt een eigen privé-ruimte. Collega&apos;s zien die alleen als jij iets met ze deelt.</span></li>
          <li><Eye aria-hidden /><span><b>Beheerders kunnen alles inzien</b>, ook je privé-pagina&apos;s. Elke keer dat een beheerder iets bekijkt wat niet met hem gedeeld is, wordt dat vastgelegd.</span></li>
          <li><KeyRound aria-hidden /><span>Zet hier <b>geen wachtwoorden of inloggegevens</b> neer. Gebruik daarvoor een wachtwoordmanager.</span></li>
          <li><FolderOpen aria-hidden /><span>Bestanden blijven in Box. Projecten waar collega&apos;s op wachten blijven in Monday.</span></li>
        </ul>
        <form action={acceptPrivacy}>
          <button className="btn primary" type="submit" style={{ width: "100%" }}>Begrepen, aan de slag <ArrowRight aria-hidden /></button>
        </form>
      </div>
    </main>
  );
}
