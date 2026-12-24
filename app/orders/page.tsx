import type { Metadata } from "next";
import Link from "next/link";
import { until } from "@/components/bits";
import { stage } from "@/components/stage";
import { money } from "@/lib/domain";
import { mustMe } from "@/lib/server/auth";
import { sql } from "@/lib/server/db";
import type { Offer, Order, Problem } from "@/lib/server/types";
export const metadata: Metadata = { title: "Orders" };
export default async function Page() {
  const p = await mustMe("/orders");
  const os = await sql<(Order & { ps: Problem["status"] | null })[]>`select o.*, pr.status ps from orders o left join problems pr on pr.order_id = o.id where ${p.id} in (buyer_id, seller_id) and not (o.status = 'cancelled' and o.payment_ref is null) order by created_at desc limit 200`;
  const waits = await sql<(Offer & { title: string; photos: string[]; ends_at: Date | null; live: number })[]>`select f.*, l.title, l.photos, l.ends_at, l.price_cents live from offers f join listings l on l.id = f.listing_id where f.buyer_id = ${p.id} and f.status in ('waiting','countered') order by f.created_at desc`;
  const seen = await sql<{ id: string; title: string; photos: string[]; price_cents: number; status: string }[]>`select l.id, l.title, l.photos, l.price_cents, l.status from watches w join listings l on l.id = w.listing_id where w.profile_id = ${p.id} and l.status <> 'removed' order by w.at desc limit 50`;
  const list = (h: string, xs: (typeof os)[number][], empty: string) => <section className="mt-10"><h2>{h}</h2>{xs.length ? <ul className="mt-2">{xs.map((o) => { const s = stage(o, p.id, o.ps); return <li key={o.id}><Link href={`/orders/${o.id}`} className="grid grid-cols-[5rem_1fr] items-center gap-4 border-t-2 border-line py-4 text-ink no-underline hover:bg-foam"><img src={o.item.photos[0]} alt="" className="size-20 rounded-xl object-cover" /><span className="min-w-0"><span className="block leading-snug">{o.item.title}</span><strong className={s.act ? "text-buoyd" : ""}>{s.title}</strong><span className="hint block">{money(o.buyer_id === p.id ? o.total_cents : o.item_cents)}, order {o.number}</span></span></Link></li>; })}</ul> : <p className="mt-2 text-soft">{empty}</p>}</section>;
  return <div className="narrow pt-8"><h1>Orders</h1>
    {!!waits.length && <section className="mt-8"><h2>Offers and bids</h2><ul>{waits.map((w) => <li key={w.id} className="mt-3 grid grid-cols-[5rem_1fr] gap-4"><img src={w.photos[0]} alt="" className="size-20 rounded-xl object-cover" /><div><Link href={`/item/${w.listing_id}`}>{w.title}</Link><p>{w.kind === "bid" ? <>At {money(w.live)}. Your maximum is <strong>{money(w.price_cents)}</strong>. Ends {until(w.ends_at!)}.</> : w.status === "countered" ? <strong className="text-buoyd">The seller says {money(w.counter_cents!)}. Answer {until(w.expires_at!)}.</strong> : <>You offered <strong>{money(w.price_cents)}</strong>. They answer {until(w.expires_at!)} or it ends.</>}</p></div></li>)}</ul></section>}
    {!!seen.length && <section className="mt-8"><h2>Watching</h2><ul>{seen.map((w) => <li key={w.id} className="mt-3 grid grid-cols-[5rem_1fr] gap-4"><img src={w.photos[0]} alt="" className="size-20 rounded-xl object-cover" /><div><Link href={`/item/${w.id}`}>{w.title}</Link><p>{w.status === "active" ? <strong>{money(w.price_cents)}</strong> : "No longer for sale"}</p></div></li>)}</ul></section>}
    {list("Bought", os.filter((o) => o.buyer_id === p.id), "Nothing bought yet.")}{os.some((o) => o.seller_id === p.id) && list("Sold", os.filter((o) => o.seller_id === p.id && o.status !== "pending_payment"), "Nothing sold yet.")}</div>;
}
