// Maakt een inlogcookie voor test@homebase.local (de testlogin staat uit in een productiebuild).
// Alleen voor de lokale testdatabase met AUTH_SECRET=dev-only.
import { encode } from "@auth/core/jwt";
import postgres from "postgres";
import { writeFileSync } from "node:fs";

const url = process.env.DATABASE_URL ?? "postgres://homebase:homebase@localhost:5432/homebase_test";
if (!/localhost|127\.0\.0\.1/.test(url)) throw new Error("Alleen tegen een lokale database.");
const sql = postgres(url, { onnotice: () => {} });
const [u] = await sql`SELECT id, email, name FROM app_homebase.users WHERE email = 'test@homebase.local'`;
await sql.end();
if (!u) throw new Error("Testgebruiker ontbreekt; vul eerst het grote bord.");
const value = await encode({
  token: { uid: u.id, sub: u.id, email: u.email, name: u.name },
  secret: "dev-only",
  salt: "authjs.session-token",
  maxAge: 86400,
});
writeFileSync(
  process.argv[2],
  JSON.stringify([
    { name: "authjs.session-token", value, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax", expires: Math.floor(Date.now() / 1000) + 86400 },
  ]),
);
