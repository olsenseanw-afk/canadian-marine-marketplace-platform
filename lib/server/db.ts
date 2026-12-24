import "server-only";
import postgres from "postgres";
const g = globalThis as unknown as { __sql?: postgres.Sql };
function make() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  // prepare:false because Supabase's transaction pooler doesn't support prepared statements.
  return postgres(url, { prepare: false, max: Number(process.env.DB_POOL ?? 5), idle_timeout: 20, onnotice: () => {} });
}
export const sql: postgres.Sql = new Proxy((() => {}) as unknown as postgres.Sql, {
  apply: (_t, _s, a) => (g.__sql ??= make() as never as postgres.Sql)(...(a as [never])),
  get: (_t, k) => { const s = (g.__sql ??= make()); const v = (s as never as Record<PropertyKey, unknown>)[k]; return typeof v === "function" ? v.bind(s) : v; },
});
export type Tx = postgres.TransactionSql;
