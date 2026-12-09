/**
 * Verbindingsopties voor PostgreSQL, gedeeld door de app en het migratiescript (zonder afhankelijkheden,
 * want het script draait los op Azure).
 *
 * Alles staat in het eigen schema `app_homebase` (op het DTG-dataplatform mag een app alleen daar iets maken);
 * daarom zetten we het search_path, zodat ook ruwe SQL zonder schemanaam werkt.
 *
 * Met DATABASE_AUTH=entra logt de app in met een Entra-token in plaats van een wachtwoord. Het dataplatform
 * (`dtg-data-platform-pg`) staat alleen Entra-login toe. Op Azure App Service komt het token van de managed
 * identity van de app; lokaal van `az login`. Tokens verlopen na ongeveer een uur, dus verbindingen worden
 * na 30 minuten vervangen en halen dan een nieuw token.
 */
export const APP_SCHEMA = "app_homebase";

const ENTRA_RESOURCE = "https://ossrdbms-aad.database.windows.net";

async function entraToken(): Promise<string> {
  const endpoint = process.env.IDENTITY_ENDPOINT;
  const header = process.env.IDENTITY_HEADER;
  if (endpoint && header) {
    const url = `${endpoint}?resource=${encodeURIComponent(ENTRA_RESOURCE)}&api-version=2019-08-01`;
    const res = await fetch(url, { headers: { "X-IDENTITY-HEADER": header } });
    if (!res.ok) throw new Error(`Managed identity gaf geen token (${res.status}).`);
    return ((await res.json()) as { access_token: string }).access_token;
  }
  // Lokaal: het token van de ingelogde `az`-gebruiker.
  const { execFileSync } = await import("node:child_process");
  return execFileSync("az", ["account", "get-access-token", "--resource-type", "oss-rdbms", "--query", "accessToken", "-o", "tsv"], {
    encoding: "utf8",
  }).trim();
}

export function pgOptions(url: string, max: number) {
  const entra = process.env.DATABASE_AUTH === "entra";
  return {
    max,
    // Sluit inactieve verbindingen na 60s zodat de database minder geheugen en CU's vasthoudt in rust.
    idle_timeout: 60,
    ssl: entra || url.includes("sslmode=require") ? ("require" as const) : undefined,
    connection: { search_path: APP_SCHEMA },
    onnotice: () => {},
    ...(entra ? { password: entraToken, max_lifetime: 30 * 60 } : {}),
  };
}
