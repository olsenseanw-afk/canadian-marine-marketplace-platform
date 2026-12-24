"use client";
import { useState } from "react";
import { saveListing } from "@/app/actions";
import { CATEGORIES, AUCTION_DAYS, CONDITIONS, MIN_PRICE } from "@/lib/config";
import { feeOn, itemRules, money, toCents } from "@/lib/domain";
import type { Listing } from "@/lib/server/types";
import { Btn, Form } from "./Form";
import { Photos } from "./Photos";
export function SellForm({ l, city }: { l?: Listing; city: string | null }) {
  const d = (c?: number) => (c ? (c % 100 ? (c / 100).toFixed(2) : String(c / 100)) : "");
  const [cat, setCat] = useState(l?.category ?? ""), [title, setTitle] = useState(l?.title ?? ""), [price, setPrice] = useState(d(l?.price_cents)), [kind, setKind] = useState<string>(l?.format ?? "fixed"), [ships, setShips] = useState(l?.ships ?? true);
  const a = toCents(price), auction = kind === "auction", r = itemRules(cat, title), fine = a >= MIN_PRICE;
  return (
    <Form action={saveListing} className="mt-6 grid gap-10">
      {l && <input type="hidden" name="id" value={l.id} />}
      <section><h2>1. Photos</h2><p className="hint mb-3">Show any wear. The first photo is the one buyers see.</p><Photos initial={l?.photos} /></section>
      <section className="grid gap-4"><h2>2. What is it?</h2>
        <label>Title<input name="title" value={title} onChange={(e) => setTitle(e.target.value)} required minLength={5} maxLength={120} placeholder="Garmin chartplotter, 9 inch, with mount" /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label>Category<select name="category" value={cat} onChange={(e) => setCat(e.target.value)} required><option value="" disabled>Choose</option>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Condition<select name="condition" defaultValue={l?.condition ?? ""} required><option value="" disabled>Choose</option>{Object.entries(CONDITIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          {r.serial && <label className="sm:col-span-2">Serial number<input name="serial" defaultValue={l?.serial_number ?? ""} maxLength={60} /><span className="hint">Keeps stolen gear out. Only your buyer sees it.</span></label>}
          <label>Brand (optional)<input name="brand" defaultValue={l?.brand ?? ""} maxLength={60} /></label>
          <label>Part number (optional)<input name="part_number" defaultValue={l?.part_number ?? ""} maxLength={60} /></label>
          <label className="sm:col-span-2">What does it fit? (optional)<input name="fits" defaultValue={l?.fits ?? ""} maxLength={300} placeholder="Mercury 40 to 60 hp, 1999 and newer" /></label>
        </div>
        <label>Tell buyers about it<textarea name="description" rows={5} defaultValue={l?.description} maxLength={5000} placeholder="How old it is, what works, what doesn’t, what’s included." /></label>
        {l?.sku && <input type="hidden" name="sku" value={l.sku} />}
      </section>
      <section className="grid gap-4"><h2>3. Your price</h2>
        <fieldset><legend className="sr-only">How to sell it</legend><div className="grid gap-3 sm:grid-cols-2">{[["fixed", "Set a price", "It stays up until it sells."], ["auction", "Run an auction", "Highest bid wins. Good for rare things."]].map(([v, t, h]) => <label key={v} className={`flex cursor-pointer gap-3 rounded-xl border p-4 ${kind === v ? "border-ink ring-1 ring-ink" : "border-line"}`}><input type="radio" name="format" value={v} checked={kind === v} onChange={() => setKind(v)} /><span><strong className="block">{t}</strong><span className="hint">{h}</span></span></label>)}</div></fieldset>
        <div className="grid gap-4 sm:grid-cols-2"><label>{auction ? "Opening bid" : "Price"}<input name="price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} required placeholder="$400" className="!text-2xl font-bold" />{auction && <span className="hint">Make it the least you’d take. One bid is enough to sell it.</span>}</label>
          {auction ? <label>Runs for<select name="days" defaultValue={l?.days ?? 7}>{AUCTION_DAYS.map((n) => <option key={n} value={n}>{n} days</option>)}</select></label> : <label>How many do you have?<input name="quantity" type="number" min={1} max={999} defaultValue={l?.quantity ?? 1} /></label>}</div>
        {!auction && <label className="flex items-center gap-3"><input type="checkbox" name="offers" defaultChecked={l?.offers_ok ?? true} />Let buyers make offers. You can accept, counter or decline.</label>}
        <p className="panel" aria-live="polite">{fine ? <>You keep <strong>{money(a - feeOn(a))}</strong>{auction ? " if it sells at the opening bid" : " when it sells"}, after our 8% fee. That covers card costs, and it’s free to list.</> : <>Enter {money(MIN_PRICE)} or more to see what you’d keep.</>}</p>
      </section>
      <section className="grid gap-3"><h2>4. How does the buyer get it?</h2>
        <label className="flex items-center gap-3"><input type="checkbox" name="pickup" defaultChecked={l?.pickup ?? true} />Pickup{city && ` in ${city}`}. Your address is shown only after they pay.</label>
        {r.pickupOnly ? <p className="panel">This kind of item is pickup only. It’s too big or can’t go by regular mail.</p> : <><label className="flex items-center gap-3"><input type="checkbox" name="ships" checked={ships} onChange={(e) => setShips(e.target.checked)} />Shipping. The buyer pays, and you print a label.</label>
          {ships && <div className="grid grid-cols-2 gap-4 sm:grid-cols-4"><label>Weight, kg<input name="weight" type="number" step="0.01" min="0.01" max="30" defaultValue={l?.weight_g ? l.weight_g / 1000 : ""} /></label>{(["length", "width", "height"] as const).map((k) => <label key={k} className="capitalize">{k}, cm<input name={k} type="number" min="1" max="200" defaultValue={l?.[`${k}_cm`] ?? ""} /></label>)}<p className="hint col-span-full">Measure it packed in the box. If it’s wrong, the carrier bills you the difference.</p></div>}</>}
        <label className="flex items-center gap-3"><input type="checkbox" name="returns" defaultChecked={l?.returns_ok} />Take returns if they change their mind. They pay shipping both ways.</label>
      </section>
      <div className="flex flex-wrap gap-3"><Btn name="go" value="publish" className="btn go text-xl">Put it up for sale</Btn><Btn name="go" value="draft" className="btn alt">Save for later</Btn></div>
    </Form>
  );
}
