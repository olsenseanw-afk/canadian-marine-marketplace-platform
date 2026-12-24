import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { answer, ask, offerDo, report, watch } from "@/app/actions";
import { until } from "@/components/bits";
import { Btn, Form } from "@/components/Form";
import { Gallery } from "@/components/Gallery";
import { CATEGORIES, CONDITIONS, INSPECT_DAYS, SHIP_BUSINESS_DAYS } from "@/lib/config";
import { day, dayTime, money } from "@/lib/domain";
import { areaOf } from "@/lib/geo";
import { me } from "@/lib/server/auth";
import { publicView, sellerFacts } from "@/lib/server/catalog";
import { now } from "@/lib/server/clock";
import { sql } from "@/lib/server/db";
import { minBid, preview, profile } from "@/lib/server/engine";
import type { Listing, Offer } from "@/lib/server/types";
type P = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };
const load = cache(async (id: string) => { if (!/^[0-9a-f-]{36}$/.test(id)) return null; const [l] = await sql<Listing[]>`select * from listings where id = ${id} and status not in ('draft','removed')`; return l ?? null; });
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const l = await load((await params).id); if (!l) return { title: "Not found" };
  const v = publicView(l); return { title: l.title, description: `${money(v.price)}${l.format === "auction" ? " current bid" : ""}. ${l.city}, Ontario.`, openGraph: { images: l.photos.slice(0, 1) } };
}
export default async function Page({ params, searchParams }: P) {
  const raw = await load((await params).id), s = await searchParams, p = await me();
  if (!raw) notFound();
  const l = publicView(raw, areaOf(p?.postal_code ?? undefined)), seller = await sellerFacts(l.seller_id), own = p?.id === l.seller_id;
  const [mine] = p ? await sql<Offer[]>`select * from offers where listing_id = ${l.id} and buyer_id = ${p.id} and status in ('waiting','countered')` : [];
  const [w] = await sql<{ n: number; mine: boolean }[]>`select count(*)::int n, coalesce(bool_or(profile_id = ${p?.id ?? null}), false) mine from watches where listing_id = ${l.id}`;
  const auction = l.format === "auction";
  const [lead] = auction && mine ? await sql<{ buyer_id: string }[]>`select buyer_id from offers where listing_id = ${l.id} and status = 'waiting' order by price_cents desc, ranked_at, id limit 1` : [];
  const winning = !!lead && lead.buyer_id === p?.id;
  const counter = mine?.status === "countered" ? preview(raw, await profile(sql, l.seller_id), mine.counter_cents!, 1, mine.fulfilment, mine.address?.province ?? "", mine.shipping_cents).total_cents : 0;
  const qs = await sql<{ id: string; body: string; answer: string | null; created_at: Date }[]>`select id, body, answer, created_at from questions where listing_id = ${l.id} order by created_at desc limit 50`;
  const open = l.status === "active" && (!l.ends_at || l.ends_at > now()) && seller.ok, held = open && l.stock < 1;
  const facts = ([["Condition", CONDITIONS[l.condition]], ["Brand", l.brand], ["Part number", l.part_number], ["Fits", l.fits], ["Category", CATEGORIES.find((c) => c.id === l.category)?.name], ["Serial number", l.has_serial ? "On file with us. You’ll see it after you buy." : null]] as const).filter((x) => x[1]);
  return (
    <div className="wrap pt-6">
      {s.new && own && <p className="panel mb-6"><strong>It’s for sale.</strong> We’ll email you when someone asks, offers, bids or buys. <Link href="/sell">Back to selling</Link></p>}
      {s.sent && mine && <p className="panel mb-6"><strong>{auction ? "Your bid is in." : "Your offer is sent."}</strong> {auction ? "We bid for you, one step at a time, up to your maximum. We’ll email you if you’re outbid." : "The seller has 48 hours to answer. We’ll email you."}</p>}
      <div className="grid gap-8 lg:grid-cols-[1.1fr_1fr]">
        <Gallery photos={l.photos} title={l.title} />
        <div>
          <h1>{l.title}</h1>
          {open ? <>
            {auction && <p className="mt-3 text-soft">{l.bids ? "Current bid" : "Opening bid"}</p>}
            <p className={`${auction ? "" : "mt-3"} font-head text-5xl font-bold`}>{money(l.price)}{l.quantity > 1 && <span className="text-xl"> each, {l.stock} left</span>}</p>
            {auction && <p className="mt-1 text-lg"><strong className="text-buoyd">Ends {until(l.ends_at!)}</strong>, {dayTime(l.ends_at!)}. {l.bids} bid{l.bids === 1 ? "" : "s"}.</p>}
            {held ? <p className="panel mt-4"><strong>Someone is checking out with this now.</strong> If they don’t finish, it’s back on sale.</p>
              : own ? <p className="panel mt-4">This is your listing. <Link href="/sell">Manage it</Link></p>
              : <div className="mt-5 grid gap-3">
                  {!auction && <Link href={`/buy/${l.id}`} className="btn go text-xl">Buy now</Link>}
                  {auction && !mine && <Link href={`/buy/${l.id}?offer=1`} className="btn go text-xl">Place a bid</Link>}
                  {auction && mine && <div className="panel"><p className="text-lg"><strong className={winning ? "text-sea" : "text-buoyd"}>{winning ? "You’re winning." : "You’ve been outbid."}</strong> Your maximum is {money(mine.price_cents)}. {winning && "Only you can see it."}</p>
                      <Form action={offerDo} className="mt-3"><input type="hidden" name="id" value={l.id} /><label>Raise my maximum<input name="amount" inputMode="decimal" placeholder={`${money(Math.max(minBid(raw), mine.price_cents + 100))} or more`} required /></label><Btn name="do" value="raise" className={`btn mt-3 ${winning ? "alt" : "go"}`}>Raise my bid</Btn></Form></div>}
                  {!auction && !mine && l.offers_ok && <Link href={`/buy/${l.id}?offer=1`} className="btn alt text-xl">Make an offer</Link>}
                  {!auction && mine && <div className="panel">{mine.status === "countered" ? <><p className="text-lg">You offered {money(mine.price_cents)}. The seller says <strong>{money(mine.counter_cents!)}</strong>.</p><p>With tax and delivery, your card would be charged <strong>{money(counter)}</strong>. Answer by {dayTime(mine.expires_at!)}.</p><Form action={offerDo} className="mt-3 flex flex-wrap gap-3"><input type="hidden" name="id" value={mine.id} /><Btn name="do" value="accept">Accept {money(mine.counter_cents!)}</Btn><Btn name="do" value="decline" className="btn alt">Decline</Btn></Form></> : <><p>You offered <strong>{money(mine.price_cents)}</strong>. The seller has until {dayTime(mine.expires_at!)} to answer.</p><Form action={offerDo}><input type="hidden" name="id" value={mine.id} /><Btn name="do" value="take_back" className="quiet">Take back my offer</Btn></Form></>}</div>}
                  <form action={watch}><input type="hidden" name="id" value={l.id} /><button className="quiet" aria-pressed={w.mine}>{w.mine ? "Watching. Stop" : auction ? "Watch, and hear before it ends" : "Watch, and hear if the price drops"}</button>{w.n > 0 && <span className="hint ml-3">{w.n} watching</span>}</form>
                </div>}
          </> : <p className="panel mt-4 text-xl"><strong>{l.status === "sold" ? "This one has sold." : "This listing has ended."}</strong> <Link href={`/?cat=${l.category}`}>See similar items</Link></p>}
          <ul className="mt-6 grid gap-2">
            {l.pickup && <li><strong>Pickup</strong> in {l.city}, Ontario{l.km != null && `, ${l.km} km from you`}.</li>}
            {l.ships && <li><strong>Shipping</strong> across Canada, except Quebec for now. Goes out within {SHIP_BUSINESS_DAYS} business days.</li>}
            <li><strong>We hold your money</strong> until you’ve checked it over{l.ships && `: ${INSPECT_DAYS} days after delivery`}. <Link href="/how#protection">Your protection</Link></li>
            <li><strong>Returns:</strong> {l.returns_ok ? "you can also change your mind. You pay shipping." : "only if it’s damaged, wrong or not as described."}</li>
          </ul>
        </div>
      </div>
      <div className="mt-10 grid gap-10 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <h2>About it</h2>
          <p className="mt-3 whitespace-pre-line">{l.description || "The seller hasn’t added a description. Ask below."}</p>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">{facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-soft">{k}</dt><dd>{v}</dd></div>)}</dl>
        </div>
        <div>
          <h2>Seller</h2>
          <p className="mt-3"><strong>{seller.name}</strong>, {seller.dealer ? "dealer" : "private seller"} since {new Date(seller.since).getFullYear()}</p>
          <p>{seller.sold ? `${seller.sold} sold.` : "No sales here yet."} {seller.rated > 0 && `${seller.good} of ${seller.rated} who rated ${seller.rated === 1 ? "was" : "were"} happy.`}</p>
          <p className="hint">{seller.registered ? "GST/HST is added at checkout." : "Private seller: no GST/HST is added."}</p>
        </div>
      </div>
      <section id="questions" className="mt-10 max-w-2xl"><h2>Questions</h2>
        {qs.map((q) => <div key={q.id} className="mt-4 border-t-2 border-line pt-4"><p><strong>{q.body}</strong> <span className="hint">{day(q.created_at)}</span></p>{q.answer ? <p className="mt-1">{q.answer}</p> : own ? <Form action={answer} className="mt-2"><input type="hidden" name="id" value={q.id} /><label>Your answer<textarea name="body" rows={2} maxLength={1000} required /></label><Btn className="btn alt mt-2">Answer</Btn></Form> : <p className="hint">Not answered yet.</p>}</div>)}
        {!own && open && (p ? <Form action={ask} className="mt-4"><input type="hidden" name="id" value={l.id} /><label>Ask the seller. Everyone can see the answer.<textarea name="body" rows={2} maxLength={1000} required /></label><Btn className="btn alt mt-2">Ask</Btn></Form> : <p className="mt-3"><Link href={`/login?next=/item/${l.id}`}>Sign in to ask a question</Link></p>)}
      </section>
      {!own && p && <details className="mt-8 max-w-2xl"><summary className="text-soft underline">Report this listing</summary><Form action={report}><input type="hidden" name="id" value={l.id} /><label>What’s wrong?<select name="reason" required defaultValue=""><option value="" disabled>Choose</option><option value="stolen">I think it’s stolen</option><option value="fake">It’s fake or a scam</option><option value="unsafe">It’s unsafe or not allowed</option><option value="wrong">The details are wrong</option></select></label><label className="mt-3">Anything else?<textarea name="details" rows={2} maxLength={1000} /></label><Btn className="btn alt mt-2">Send report</Btn></Form></details>}
    </div>
  );
}
