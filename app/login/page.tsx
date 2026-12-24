import type { Metadata } from "next";
import { demoAs } from "@/app/actions";
import { Login } from "@/components/Login";
import { safeNext } from "@/lib/server/auth";
import { sql } from "@/lib/server/db";
import { DEMO } from "@/lib/server/mode";
export const metadata: Metadata = { title: "Sign in" };
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const ps = DEMO ? await sql<{ id: string; n: string }[]>`select id, coalesce(business_name, display_name) n from profiles where display_name <> '' order by created_at` : [];
  return <div className="narrow pt-10"><h1>Sign in</h1>
    {DEMO ? <><p className="mt-3">This is the demo. Choose who to be:</p><form action={demoAs} className="mt-4 grid gap-3"><input type="hidden" name="next" value={next} />{ps.map((p) => <button key={p.id} name="id" value={p.id} className="btn alt">{p.n}</button>)}</form></> : <Login next={next} />}</div>;
}
