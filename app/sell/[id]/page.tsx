import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listingDo } from "@/app/actions";
import { Btn, Form } from "@/components/Form";
import { SellForm } from "@/components/SellForm";
import { mustMe } from "@/lib/server/auth";
import { sql } from "@/lib/server/db";
import type { Listing } from "@/lib/server/types";
export const metadata: Metadata = { title: "Sell an item" };
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ why?: string }> }) {
  const { id } = await params, p = await mustMe(`/sell/${id}`); let l: Listing | undefined;
  if (id !== "new") { if (!/^[0-9a-f-]{36}$/.test(id)) notFound(); [l] = await sql<Listing[]>`select * from listings where id = ${id} and seller_id = ${p.id} and status = 'draft'`; if (!l) notFound(); }
  const why = !!(await searchParams).why;
  return <div className="narrow pt-8"><h1>{l ? "Finish your listing" : "Sell an item"}</h1>
    {why && <p className="panel mt-4">Your draft is saved, but it isn’t for sale yet. Press “Put it up for sale” to see what’s missing.</p>}
    {!p.payouts_ready && <p className="panel mt-4">You can fill this in now. Before it goes live, <Link href="/account">set up how you get paid</Link>.</p>}
    <SellForm l={l} city={p.city} />{l && <Form action={listingDo} sure="Delete this draft?" className="mt-6"><input type="hidden" name="id" value={l.id} /><Btn className="quiet" name="do" value="delete">Delete draft</Btn></Form>}</div>;
}
