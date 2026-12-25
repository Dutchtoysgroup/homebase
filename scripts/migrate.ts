// Voert de SQL-migraties uit de map drizzle/ uit op DATABASE_URL. Wordt ook bij elke uitrol op Azure gedraaid.
//
// Eigen runner in plaats van de migrator van drizzle-orm: die doet altijd eerst `CREATE SCHEMA IF NOT EXISTS`,
// en dat weigert PostgreSQL voor een app zonder CREATE-recht op de database, ook als het schema al bestaat.
// Op een gedeelde databaseserver maakt de beheerder het schema `app_homebase` aan en is de app er eigenaar van.
// De administratie is dezelfde als die van drizzle (__drizzle_migrations: hash en tijdstempel uit _journal.json).
import postgres from "postgres";
import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL ontbreekt.");
  process.exit(1);
}

// Lokaal staat dit script in scripts/, in het uitrolpakket op Azure naast de map drizzle/ en pg-options.ts.
const here = import.meta.dirname;
const local = path.join(here, "drizzle");
const migrationsFolder = fs.existsSync(local) ? local : path.join(here, "..", "drizzle");
const optionsFile = fs.existsSync(path.join(here, "pg-options.ts")) ? "./pg-options.ts" : "../src/db/pg-options.ts";
const { pgOptions, APP_SCHEMA } = (await import(optionsFile)) as typeof import("../src/db/pg-options.ts");

const sql = postgres(url, pgOptions(url, 1));

const [exists] = await sql`SELECT 1 AS ok FROM pg_namespace WHERE nspname = ${APP_SCHEMA}`;
if (!exists) await sql.unsafe(`CREATE SCHEMA "${APP_SCHEMA}"`); // lokaal en in tests; op een gedeelde server bestaat hij al
await sql.unsafe(`CREATE TABLE IF NOT EXISTS "${APP_SCHEMA}"."__drizzle_migrations" (id serial PRIMARY KEY, hash text NOT NULL, created_at bigint)`);

const journal = JSON.parse(fs.readFileSync(path.join(migrationsFolder, "meta", "_journal.json"), "utf8")) as {
  entries: { tag: string; when: number }[];
};
const [last] = await sql<{ created_at: string | null }[]>`
  SELECT created_at FROM ${sql(APP_SCHEMA)}.__drizzle_migrations ORDER BY created_at DESC LIMIT 1`;
const lastWhen = last?.created_at ? Number(last.created_at) : 0;

let applied = 0;
for (const entry of journal.entries) {
  if (entry.when <= lastWhen) continue;
  const file = fs.readFileSync(path.join(migrationsFolder, `${entry.tag}.sql`), "utf8");
  const hash = crypto.createHash("sha256").update(file).digest("hex");
  const statements = file.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean);
  await sql.begin(async (tx) => {
    for (const statement of statements) await tx.unsafe(statement);
    await tx`INSERT INTO ${tx(APP_SCHEMA)}.__drizzle_migrations (hash, created_at) VALUES (${hash}, ${entry.when})`;
  });
  applied++;
  console.log(`Migratie ${entry.tag} uitgevoerd.`);
}
await sql.end();
console.log(applied ? "Migraties uitgevoerd." : "Database is bij.");
