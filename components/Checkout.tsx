"use client";
import { startTransition, useActionState, useState } from "react";
import { buy, getQuotes } from "@/app/actions";
import { NO_SHOW_MAX, NO_SHOW_RATE, OFFER_HOURS } from "@/lib/config";
import { money, toCents } from "@/lib/domain";
import { AddressFields } from "./AddressFields";
import { Said } from "./Form";
type Props = { mode: "buy" | "offer" | "bid"; least: number; id: string; price: number; stock: number; ships: boolean; pickup: boolean; city: string; returns: boolean; here: { gst: number; pst: number }; address: Parameters<typeof AddressFields>[0]["a"] };
export function Checkout(x: Props) {
  const [how, setHow] = useState<"ship" | "pickup" | null>(x.ships && x.pickup ? null : x.ships ? "ship" : "pickup");
  const [qty, setQty] = useState(1), [typed, setTyped] = useState(""), [pick, setPick] = useState(0), [stale, setStale] = useState(false);
  const [qs, quote, quoting] = useActionState(getQuotes, null), [done, pay, paying] = useActionState(buy, null);
  const buying = x.mode === "buy", bid = x.mode === "bid", named = toCents(typed), okPrice = buying || (named >= x.least && (bid || named < x.price)), unit = !buying ? (okPrice ? named : 0) : x.price;
  const q = how === "ship" && !stale ? qs?.quotes?.[pick] : undefined, ready = okPrice && (how === "pickup" || !!q);
  const tax = how === "pickup" ? x.here : q ?? { gst: 0, pst: 0 }, item = unit * qty, shipping = q?.cents ?? 0;
  const gst = Math.round(((item + shipping) * tax.gst) / 100), pst = Math.round(((item + shipping) * tax.pst) / 100);
  const row = (a: string, b: string, big = false) => <div className={`flex justify-between gap-4 ${big ? "mt-2 border-t-2 border-line pt-2 font-head text-2xl font-bold" : ""}`}><span>{a}</span><span className="tabular-nums">{b}</span></div>;
  const submit = (e: React.FormEvent<HTMLFormElement>, run: (f: FormData) => void) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => run(f)); };
  return (
    <div className="mt-6 grid gap-8">
      {!buying && <label><span className="text-xl font-bold">{bid ? "What’s the most you’d pay?" : "What’s your offer?"}</span><input value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="decimal" placeholder="$" className="!text-3xl font-head font-bold" />
        <span className={typed && !okPrice ? "text-buoyd" : "hint"}>{typed && !okPrice ? (!bid && named >= x.price ? `You can buy it now for ${money(x.price)}.` : `Enter ${money(x.least)} or more.`) : bid ? `Bids start at ${money(x.least)}. Your maximum stays private. We bid just enough to keep you ahead.` : `The price is ${money(x.price)}.`}</span></label>}
      {buying && x.stock > 1 && <label className="max-w-40">How many?<select value={qty} onChange={(e) => { setQty(Number(e.target.value)); setStale(true); }}>{Array.from({ length: Math.min(x.stock, 20) }, (_, i) => <option key={i}>{i + 1}</option>)}</select></label>}
      {x.ships && x.pickup && <fieldset><legend className="text-xl font-bold">How do you want to get it?</legend><div className="mt-2 grid gap-3 sm:grid-cols-2">
        {([["pickup", `Pick it up in ${x.city}`, "Free. Look it over before you accept it."], ["ship", "Have it shipped", "We’ll show you the exact price."]] as const).map(([v, t, d]) => <label key={v} className={`flex cursor-pointer gap-3 rounded-xl border-2 p-4 ${how === v ? "border-sea bg-foam" : "border-line"}`}><input type="radio" name="how" checked={how === v} onChange={() => setHow(v)} /><span><strong className="block">{t}</strong><span className="hint">{d}</span></span></label>)}</div></fieldset>}
      {how === "ship" && <form onSubmit={(e) => submit(e, (f) => { setStale(false); setPick(0); quote(f); })} onChange={() => setStale(true)}><h2 className="text-xl">Where should it go?</h2><input type="hidden" name="id" value={x.id} /><input type="hidden" name="quantity" value={qty} />
        <div className="mt-3"><AddressFields a={x.address} /></div>{(!q || quoting) && <button className="btn alt mt-4" disabled={quoting}>{quoting ? "Checking carriers…" : "Get shipping price"}</button>}<Said s={quoting ? null : qs} /></form>}
      {how === "ship" && !stale && !!qs?.quotes?.length && qs.quotes.length > 1 && <fieldset><legend className="text-xl font-bold">How fast?</legend>{qs.quotes.map((r, i) => <label key={r.id} className="mt-2 flex min-h-12 cursor-pointer items-center gap-3"><input type="radio" name="speed" checked={pick === i} onChange={() => setPick(i)} /><span>{r.name}{r.days ? `, about ${r.days} business days` : ""}: <strong>{money(r.cents)}</strong></span></label>)}</fieldset>}
      {ready && <form onSubmit={(e) => submit(e, pay)} className="panel">
        {row(qty > 1 ? `Item × ${qty}` : "Item", money(item))}{how === "ship" && row("Shipping", money(shipping))}{gst > 0 && row("GST/HST", money(gst))}{pst > 0 && row("Provincial sales tax", money(pst))}{row(bid ? "The most you’d pay" : "Total", money(item + shipping + gst + pst), true)}
        {Object.entries({ id: x.id, how: how!, quote: q?.id ?? "", quantity: qty, expected: x.price, offer: buying ? 0 : 1, price: typed }).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <button className="btn go mt-4 w-full text-xl" disabled={paying}>{paying ? "One moment…" : bid ? "Add my card and bid" : buying ? "Pay" : "Add my card and send offer"}</button><Said s={done} />
        <p className="hint mt-3">{bid ? "A bid is a promise to buy. If you win, your card is charged when the auction ends. If you don’t, it isn’t." : !buying ? `If the seller accepts within ${OFFER_HOURS} hours, it’s a sale and your card is charged. You can take your offer back until then.` : how === "pickup" ? `Pay here, never in person. The seller is paid only when you give them your code. If you miss two agreed pickups, ${NO_SHOW_RATE * 100}% is kept (${money(NO_SHOW_MAX)} at most).` : `The seller is paid 3 days after it’s delivered, if you haven’t reported a problem.${x.returns ? "" : " This seller doesn’t take returns for a change of mind."}`}</p>
      </form>}
    </div>
  );
}
