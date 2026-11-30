import { HomebaseMark } from "@/components/Logo";
import { NaarDeApp } from "./NaarDeApp";

export const metadata = { title: "Ingelogd in de app" };

const fouten: Record<string, string> = {
  verzoek: "Deze inloglink is niet (meer) geldig. Klik in de Homebase-app opnieuw op Inloggen.",
  app: "De Homebase-app kon het inloggen niet afmaken. Klik in de app opnieuw op Inloggen.",
  state: "Deze inlogpoging hoort niet bij de Homebase-app die nu openstaat. Klik in de app opnieuw op Inloggen.",
};

// De browser komt hier na het inloggen in de desktop-app (zie src/lib/desktop-login.ts). De app stuurt hem hierheen
// zodra hij zelf is ingelogd (of als het mislukte, met ?fout=…). ?app=1: de app heeft homebase:// geregistreerd, dan
// kan een knop hem naar voren halen; ?openen=1: dat meteen proberen (Windows, waar de app dat zelf niet mag).
export default async function KlaarPage({ searchParams }: { searchParams: Promise<{ fout?: string; app?: string; openen?: string }> }) {
  const params = await searchParams;
  const fout = params.fout ? (fouten[params.fout] ?? fouten.app) : null;
  return (
    <main className="center">
      <div className="auth-card">
        <div className="login-brand">
          <HomebaseMark size={72} />
          <div>
            <h1>Homebase</h1>
            <div className="muted">van EXIT Toys</div>
          </div>
        </div>
        {fout ? (
          <div className="banner error" role="alert">{fout}</div>
        ) : (
          <>
            <h2>Je bent ingelogd in de Homebase-app</h2>
            <p className="muted" style={{ margin: 0 }}>Je kunt dit tabblad sluiten en verder werken in de app.</p>
            {params.app === "1" && <NaarDeApp automatisch={params.openen === "1"} />}
          </>
        )}
      </div>
    </main>
  );
}
