import type { Metadata } from "next";
import Link from "next/link";
import { listingDo, offerDo, publishDrafts } from "@/app/actions";
import { until } from "@/components/bits";
import { Btn, Form } from "@/components/Form";
import { STALE_DAYS } from "@/lib/config";
import { dayTime, feeOn, money } from "@/lib/domain";
import { mustMe } from "@/lib/server/auth";
import { DAY, now, plus } from "@/lib/server/clock";
import { sql } from "@/lib/server/db";
import type { Listing, Offer, Order } from "@/lib/server/types";
export const metadata: Metadata = { title: "Selling" };
type Row = Listing & { watching: number; asks: number };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const p = await mustMe("/sell"), s = await searchParams;
  const all = await sql<Row[]>`select l.*, (select count(*)::int from watches w where w.listing_id = l.id) watching, (select count(*)::int from questions q where q.listing_id = l.id and q.answer is null) asks from listings l
    where seller_id = ${p.id} and status in ('active','draft','ended') order by l.ends_at nulls last, l.starts_at, created_at desc limit 500`;
  const offers = await sql<(Offer & { title: string; ask: number })[]>`select f.*, l.title, l.price_cents ask from offers f join listings l on l.id = f.listing_id where l.seller_id = ${p.id} and l.status = 'active' and l.stock > 0 and f.kind = 'offer' and f.status = 'waiting' and f.expires_at > ${now()} order by f.expires_at limit 100`;
  const todo = await sql<Order[]>`select o.* from orders o left join problems pr on pr.order_id = o.id where o.seller_id = ${p.id} and (o.status = 'paid' or (o.status = 'problem' and pr.status in ('waiting_seller','return_received'))) order by act_by limit 100`;
  const [m] = await sql<{ held: number; paid: number }[]>`select coalesce(sum(item_cents + gst_cents - fee_cents) filter (where status in ('paid','shipped','delivered','problem')), 0)::int held, coalesce(sum(seller_paid_cents) filter (where completed_at > ${plus(-30 * DAY)}), 0)::int paid from orders where seller_id = ${p.id}`;
  const live = all.filter((l) => l.status === "active"), drafts = all.filter((l) => l.status === "draft"), ended = all.filter((l) => l.status === "ended" && l.stock > 0).slice(0, 50);
  const today = live.reduce((n, l) => n + l.price_cents * l.stock, 0);
  const fig = (a: string, b: string) => <div className="flex items-baseline justify-between gap-4 !py-2 sm:block"><dt className="hint">{a}</dt><dd className="text-lg font-bold tabular-nums">{b}</dd></div>;
  if (!all.length && !todo.length && !m.held && !m.paid) return <div className="wrap grid gap-8 pt-8 md:grid-cols-2 md:items-center"><img src="/dock.jpg" alt="Rowboats tied to a wooden dock on a lake" className="aspect-[4/3] w-full object-cover md:order-last" /><div><h1>Sell your boat parts and gear</h1><p className="mt-4 text-xl">Take a photo, then set a price or run an auction. Buyers can make you an offer.</p><ul className="mt-4 grid gap-1"><li>Free to list. 8% when it sells, card costs included.</li><li>You print a label, or they pick it up.</li><li>You’re paid once they have it and it’s right.</li></ul><p className="mt-6 flex flex-wrap gap-3"><Link className="btn go" href="/sell/new">Sell an item</Link><Link className="btn alt" href="/sell/import">Upload a stock list</Link></p></div></div>;
  return (
    <div className="wrap pt-8">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1>Selling</h1><p className="flex flex-wrap gap-3"><Link className="btn go" href="/sell/new">Sell an item</Link><Link className="btn alt" href="/sell/import">Upload a stock list</Link></p></div>
      {p.suspended_at && <p className="panel mt-4">Selling is paused on your account, and your listings are hidden. Reply to our email to sort it out.</p>}
      {!p.payouts_ready && <p className="panel mt-4"><strong>One thing left:</strong> <Link href="/account">set up how you get paid</Link> so your items can go live.</p>}
      {s.saved && <p className="panel mt-4">Saved. You’ll find it under Drafts.</p>}
      {s.imported && <p className="panel mt-4"><strong>{Number(s.imported)} items added as drafts.</strong>{Number(s.skipped) > 0 && ` ${Number(s.skipped)} rows were skipped because the title or price was missing or under $20.`} Add a photo to each, plus a packed size if you’ll ship it, then put them up for sale.</p>}
      <dl className="rows mt-5 sm:grid sm:grid-cols-4 sm:[&>*]:border-b">{fig("Held until buyers check", money(m.held))}{fig("Paid to you, 30 days", money(m.paid))}{fig("Stock on sale", money(today))}{p.balance_owed_cents ? fig("Owed from your next sale", money(p.balance_owed_cents)) : fig("Items on sale", String(live.length))}</dl>
      {!!todo.length && <section className="mt-10"><h2>Do these first</h2><ul className="mt-3 grid gap-3">{todo.map((o) => <li key={o.id}><Link href={`/orders/${o.id}`} className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 bg-flag px-4 py-3 text-ink no-underline hover:underline"><span><strong>{o.status === "problem" ? "Answer a problem" : o.fulfilment === "pickup" ? "Arrange pickup" : o.label_url ? "Drop it off" : "Print the label"}</strong>: {o.item.title}</span><span className="font-bold">{o.act_by && o.status === "paid" ? `Due ${until(o.act_by)}` : "Now"}</span></Link></li>)}</ul></section>}
      {!!offers.length && <section className="mt-10"><h2>Offers to answer</h2><ul className="mt-3 grid gap-3">{offers.map((o) => <li key={o.id} className="panel"><p className="text-lg"><strong>{money(o.price_cents)}</strong> for <Link href={`/item/${o.listing_id}`}>{o.title}</Link></p><p className="hint">You asked {money(o.ask)}. You’d keep {money(o.price_cents - feeOn(o.price_cents))}. Answer by {dayTime(o.expires_at!)}.</p>
        <Form action={offerDo} className="mt-3 flex flex-wrap items-end gap-3"><input type="hidden" name="id" value={o.id} /><Btn name="do" value="accept">Accept {money(o.price_cents)}</Btn><div className="flex items-end gap-2"><label className="w-32">Or ask for<input name="amount" inputMode="decimal" placeholder="$" /></label><Btn name="do" value="counter" className="btn alt">Counter</Btn></div><Btn name="do" value="decline" className="quiet">Decline</Btn></Form></li>)}</ul></section>}
      {!!live.length && <section className="mt-10"><h2>On sale</h2><ul className="mt-2">{live.map((l) => { const age = Math.floor((now().getTime() - l.starts_at!.getTime()) / DAY), old = l.format === "fixed" && age >= STALE_DAYS; return (
        <li key={l.id} className="grid grid-cols-[6rem_1fr] gap-x-4 gap-y-3 border-t border-line py-5 sm:grid-cols-[6rem_1fr_auto] sm:gap-x-5">
          <img src={l.photos[0]} alt="" className="size-24 object-cover" />
          <div className="min-w-0"><p><Link href={`/item/${l.id}`}>{l.title}</Link>{l.quantity > 1 && `, ${l.stock} left`}</p><p><strong className="text-xl">{money(l.price_cents)}</strong>{l.format === "auction" && <span className="text-buoyd"> {l.bids} bid{l.bids === 1 ? "" : "s"}, ends {until(l.ends_at!)}</span>}</p>
            <p className={old ? "text-buoyd" : "hint"}>{l.format === "fixed" && (age < 1 ? "Listed today. " : `On sale ${age} day${age === 1 ? "" : "s"}. `)}{l.watching > 0 && `${l.watching} watching. `}{l.asks > 0 && <Link href={`/item/${l.id}#questions`}>{l.asks} to answer</Link>}</p>
            {!l.bids && <Form action={listingDo} sure="Take this listing down?"><input type="hidden" name="id" value={l.id} /><Btn className="quiet" name="do" value="end">Take down</Btn></Form>}</div>
          {l.format === "fixed" && <Form action={listingDo} className="col-span-2 sm:col-span-1 sm:w-72"><input type="hidden" name="id" value={l.id} />{old && <p className="mb-1 text-base">This has been sitting. {l.watching ? `A lower price tells ${l.watching} watching.` : "Try a lower price."}</p>}<div className="flex items-end gap-2"><label className="min-w-0 flex-1 text-base">New price<input name="price" inputMode="decimal" placeholder={money(Math.max(2000, Math.round((l.price_cents * 0.9) / 100) * 100))} required /></label><Btn name="do" value="price" className="btn alt whitespace-nowrap">Change price</Btn></div></Form>}
        </li>); })}</ul></section>}
      {!!drafts.length && <section className="mt-10"><div className="flex flex-wrap items-center justify-between gap-3"><h2>Drafts</h2>{drafts.length > 1 && <Form action={publishDrafts}><Btn className="btn alt">Put all ready ones up for sale</Btn></Form>}</div><ul className="mt-3 grid gap-x-8 sm:grid-cols-2">{drafts.map((l) => <li key={l.id} className="flex items-center justify-between gap-3 border-t border-line py-3"><span className="min-w-0">{l.title} <span className="hint">{money(l.price_cents)}</span></span><Link className="btn alt shrink-0" href={`/sell/${l.id}`}>{l.photos.length ? "Finish" : "Add photo"}</Link></li>)}</ul></section>}
      {!!ended.length && <section className="mt-10"><h2>Didn’t sell</h2><ul>{ended.map((l) => <li key={l.id} className="mt-3 flex flex-wrap items-center justify-between gap-4 border-t border-line pt-3"><span>{l.title} <span className="hint">{money(l.price_cents)}</span></span><span className="flex flex-wrap items-center gap-3"><Form action={listingDo}><input type="hidden" name="id" value={l.id} /><Btn className="btn alt" name="do" value="again">List again</Btn></Form></span></li>)}</ul></section>}
    </div>
  );
}
