import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerClient } from "@supabase/ssr";
import { sql } from "./db";
import { now, plus } from "./clock";
import { DEMO, Oops } from "./mode";
import type { Profile } from "./types";

export async function supabase() {
  const jar = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => jar.getAll(), setAll: (all) => { try { all.forEach((c) => jar.set(c.name, c.value, c.options)); } catch { /* read-only in pages; proxy.ts refreshes */ } } },
  });
}
export const me = cache(async (): Promise<Profile | null> => {
  let id: string | undefined, email = "";
  if (DEMO) id = (await cookies()).get("demo_user")?.value;
  else if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const { data } = await (await supabase()).auth.getUser();
    id = data.user?.id; email = data.user?.email ?? "";
  }
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const [p] = await sql<Profile[]>`select * from profiles where id = ${id}`;
  if (p || DEMO) return p ?? null;
  const [made] = await sql<Profile[]>`insert into profiles (id, email) values (${id}, ${email}) on conflict (id) do update set email = excluded.email returning *`;
  return made;
});
export async function mustMe(next: string) {
  const p = await me();
  if (!p) redirect(`/login?next=${encodeURIComponent(next)}`);
  return p;
}
export const safeNext = (v: unknown) => (typeof v === "string" && /^\/(?![/\\])/.test(v) ? v : "/");

export async function limit(id: string, kind: string, max: number, ms: number) {
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int n from actions_log where profile_id = ${id} and kind = ${kind} and at > ${plus(-ms)}`;
  if (n >= max) throw new Oops("That's a lot in a short time. Please wait a little and try again.");
  await sql`insert into actions_log (profile_id, kind, at) values (${id}, ${kind}, ${now()})`;
}
