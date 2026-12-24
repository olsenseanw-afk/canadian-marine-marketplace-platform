import type { Metadata } from "next";
import Link from "next/link";
import { markRead, saveAccount, signOut, startPayouts } from "@/app/actions";
import { AddressFields } from "@/components/AddressFields";
import { Btn, Form } from "@/components/Form";
import { KindFields } from "@/components/KindFields";
import { SELLER_PROVINCES } from "@/lib/config";
import { dayTime } from "@/lib/domain";
import { mustMe } from "@/lib/server/auth";
import { sql } from "@/lib/server/db";
import { pay } from "@/lib/server/pay";
export const metadata: Metadata = { title: "Account" };
export default async function Page({ searchParams }: { searchParams: Promise<{ payouts?: string }> }) {
  const p = await mustMe("/account"), back = (await searchParams).payouts;
  if (back === "back" && p.stripe_account_id && !p.payouts_ready) { p.payouts_ready = await pay().ready(p.stripe_account_id).catch(() => false); if (p.payouts_ready) await sql`update profiles set payouts_ready = true where id = ${p.id}`; }
  const ns = await sql<{ id: string; title: string; body: string; href: string; read_at: Date | null; created_at: Date }[]>`select * from notifications where profile_id = ${p.id} order by id desc limit 30`;
  const can = SELLER_PROVINCES.includes(p.province ?? "");
  return <div className="narrow pt-8"><h1>Account</h1><p className="hint mt-1">{p.email}</p>
    <section className="mt-8"><div className="flex items-center justify-between gap-3"><h2>What’s new</h2>{ns.some((n) => !n.read_at) && <form action={markRead}><button className="quiet">Mark all as seen</button></form>}</div>
      {ns.length ? <ul className="mt-2 max-h-96 overflow-y-auto" tabIndex={0} aria-label="Updates">{ns.map((n) => <li key={n.id} className="border-t-2 border-line"><Link href={n.href} className="block py-3 text-ink no-underline hover:bg-foam">{!n.read_at && <span className="mr-2 inline-block size-3 rounded-full bg-buoy"><span className="sr-only">New</span></span>}<strong>{n.title}</strong><span className="block">{n.body}</span><span className="hint">{dayTime(n.created_at)}</span></Link></li>)}</ul> : <p className="mt-2 text-soft">Nothing yet.</p>}</section>
    <section className="mt-10"><h2>Your details</h2><Form action={saveAccount} className="mt-3 grid gap-4"><AddressFields a={{ name: p.display_name, phone: p.phone, line1: p.line1, line2: p.line2, city: p.city, postal: p.postal_code }} /><KindFields kind={p.kind} business={p.business_name} gst={p.gst_number} /><Btn className="btn go justify-self-start">Save</Btn></Form></section>
    <section className="mt-10"><h2>Getting paid</h2>{p.payouts_ready ? <p className="panel mt-3"><strong>You’re set up.</strong> Money from sales goes to your bank account.</p> : <><p className="mt-2">{back === "back" ? "Stripe is still checking your details. That usually takes a few minutes, and sometimes a day. If it asked for more, continue below." : "Only needed if you sell. Stripe checks who you are and holds your bank details. We never see them. Have photo ID and your bank details ready."}</p>{p.line1 ? can ? <Form action={startPayouts} className="mt-3"><Btn>{back ? "Continue with Stripe" : "Set up getting paid"}</Btn></Form> : <p className="panel mt-3">For now, sellers need to be in Ontario. You can buy from anywhere in Canada except Quebec.</p> : <p className="hint mt-2">Save your details above first.</p>}</>}</section>
    <form action={signOut} className="mt-10"><button className="quiet">Sign out</button></form></div>;
}
