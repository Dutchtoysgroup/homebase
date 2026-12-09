import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { pgOptions } from "./pg-options";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL ontbreekt. Zie .env.example.");

// Eén verbinding-pool per proces; bij hot reload in development hergebruiken.
const globalForDb = globalThis as unknown as { sql?: postgres.Sql };
const sql = globalForDb.sql ?? postgres(url, pgOptions(url, 20));
if (process.env.NODE_ENV !== "production") globalForDb.sql = sql;

export const db = drizzle(sql, { schema });
export type Db = typeof db;
export { schema };
/** De ruwe verbinding, voor LISTEN (src/lib/live.ts). */
export const pgClient = sql;
