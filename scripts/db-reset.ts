// Rebuilds a LOCAL database from the migrations. Refuses to touch anything that isn't on this machine.
import postgres from "postgres";
import { readFileSync, readdirSync } from "node:fs";
export async function reset(url: string) {
  if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error("db:reset only runs against a local database");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  await sql.unsafe("drop schema if exists public cascade; create schema public; create schema if not exists auth; drop table if exists auth.users cascade; create table auth.users (id uuid primary key default gen_random_uuid(), email text);");
  for (const f of readdirSync("supabase/migrations").sort()) if (!f.includes("supabase_only")) await sql.unsafe(readFileSync(`supabase/migrations/${f}`, "utf8"));
  await sql.end();
}
if (process.argv[1]?.endsWith("db-reset.ts")) reset(process.env.DATABASE_URL!).then(() => console.log("Local database rebuilt."));
