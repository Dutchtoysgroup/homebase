import type { Metadata } from "next";
import { ArrowUpRight } from "lucide-react";
import { auth, entraEnabled } from "@/auth";
import { MicrosoftLogin } from "@/components/MicrosoftLogin";
import { t } from "@/lib/teksten";
import { BloodWindow } from "./BloodWindow";
import styles from "./blood.module.css";

export const metadata: Metadata = {
  title: { absolute: t("blood.naam") },
  description: t("blood.uitleg"),
  robots: { index: false },
  manifest: "/blood/app.webmanifest",
  icons: { icon: "/blood/icon-32.png", apple: "/blood/icon-180.png" },
};

export default async function BloodPage() {
  const session = await auth();
  if (session?.user?.id) return <BloodWindow />;

  // Inloggen gebeurt in het hoofdvenster. Microsoft krijgt de terugkeerroute naar de bèta.
  return (
    <main className={styles.signin}>
      <section>
        <div className={styles.mark} aria-hidden />
        <h1>{t("blood.naam")} <span className={styles.badge}>{t("blood.beta")}</span></h1>
        <p>{t("blood.login")}</p>
        {entraEnabled ? <MicrosoftLogin next="/blood" /> : <a className="btn primary" href="/login?next=/blood">{t("blood.aanmelden")}</a>}
        <a className={styles.normal} href="/">{t("blood.standaard")} <ArrowUpRight size={16} aria-hidden /></a>
      </section>
    </main>
  );
}
