"use client";
import Papa from "papaparse";
import { useState } from "react";
import { importRows } from "@/app/actions";
import { CATEGORIES, MIN_PRICE } from "@/lib/config";
import { feeOn, money, toCents } from "@/lib/domain";
import { Btn, Form } from "./Form";
const FIELDS = { title: ["Item name", /^(title|item ?name|name|product|desc|description|item description|item)$/i], price: ["Regular price", /(retail|msrp|list|price|sell)/i], quantity: ["How many", /(qty|quantity|on ?hand|stock|count|oh)/i], sku: ["Your stock number", /(sku|stock ?(no|num|#)|item ?(no|num|#))/i], brand: ["Brand", /(brand|make|manufacturer|mfg|vendor)/i], part: ["Part number", /(part|mpn)/i], description: ["Notes", /(notes?|details|long)/i] } as const;
type K = keyof typeof FIELDS;
export function Import() {
  const [rows, setRows] = useState<Record<string, string>[]>([]), [cols, setCols] = useState<string[]>([]), [map, setMap] = useState<Partial<Record<K, string>>>({}), [at, setAt] = useState(70), [err, setErr] = useState("");
  function read(f?: File) {
    if (!f) return; setErr("");
    if (/\.xlsx?$/i.test(f.name)) { setRows([]); return setErr("That’s an Excel file. In Excel choose File, Save as, CSV, then upload that."); }
    Papa.parse<Record<string, string>>(f, { header: true, skipEmptyLines: "greedy", transformHeader: (h, i) => h.trim() || `Column ${i + 1}`, complete: (r) => {
      const c = r.meta.fields ?? []; if (!c.length || !r.data.length) return setErr("We couldn’t find any rows in that file.");
      const used = new Set<string>(), m: Partial<Record<K, string>> = {};
      for (const k of Object.keys(FIELDS) as K[]) { const hit = c.find((x) => !used.has(x) && FIELDS[k][1].test(x)); if (hit) { m[k] = hit; used.add(hit); } }
      setCols(c); setMap(m); setRows(r.data);
    }, error: () => setErr("We couldn’t read that file. Save it as CSV and try again.") });
  }
  const mapped = rows.map((r) => Object.fromEntries((Object.keys(FIELDS) as K[]).filter((k) => map[k]).map((k) => [k, r[map[k]!] ?? ""])) as Record<K, string>);
  const good = mapped.filter((r) => r.title?.trim().length >= 5 && toCents(r.price) * (at / 100) >= MIN_PRICE), batch = good.slice(0, 500);
  const worth = good.reduce((n, r) => { const c = Math.max(MIN_PRICE, Math.round((toCents(r.price) * at) / 100)); return n + (c - feeOn(c)) * Math.max(1, Math.floor(Number(r.quantity)) || 1); }, 0);
  return (
    <div className="mt-6 grid gap-8">
      <label className="btn go cursor-pointer justify-self-start focus-within:outline-3 focus-within:outline-buoy">Choose a CSV file<input type="file" accept=".csv,text/csv,.xls,.xlsx" className="sr-only" onChange={(e) => read(e.target.files?.[0])} /></label>{err && <p role="alert" className="text-buoyd">{err}</p>}
      {!!rows.length && <>
        <section className="grid gap-4"><h2>Check the columns</h2><div className="grid gap-4 sm:grid-cols-2">{(Object.keys(FIELDS) as K[]).map((k) => <label key={k}>{FIELDS[k][0]}<select value={map[k] ?? ""} onChange={(e) => setMap({ ...map, [k]: e.target.value || undefined })}><option value="">Not in my file</option>{cols.map((c) => <option key={c}>{c}</option>)}</select></label>)}</div>
          {!!good.length && <p className="hint">First item: {good[0].title}, {money(toCents(good[0].price))}{good[0].quantity && `, ${good[0].quantity} in stock`}</p>}</section>
        <Form action={importRows} className="grid gap-5"><h2>Set prices for all of it</h2><input type="hidden" name="rows" value={JSON.stringify(batch)} />
          <label>Price everything at <strong>{at}%</strong> of regular price<input type="range" name="at" min={5} max={100} step={5} value={at} onChange={(e) => setAt(+e.target.value)} className="block h-11 w-full accent-ink" /><span className="hint">You can change any price later.</span></label>
          <label className="flex items-center gap-3"><input type="checkbox" name="offers" defaultChecked />Let buyers make offers</label>
          <div className="grid gap-4 sm:grid-cols-2"><label>Category<select name="category" required defaultValue=""><option value="" disabled>Choose</option>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Condition<select name="condition"><option value="new">New</option><option value="used">Used, works</option></select></label></div>
          {good.length ? <div className="panel"><p className="font-head text-3xl font-bold leading-tight">{money(Math.round(worth / 100) * 100)}</p><p>is what you’d keep if all of it sold, after fees. {good.length} of {rows.length} rows are ready{rows.length > good.length && "; the rest have no name, no price, or fall under $20"}.</p></div> : <p className="panel">No rows are ready. Check that the item name and price columns are right.</p>}
          {good.length > 500 && <p className="hint">We’ll add the first 500 now. Upload the rest as another file.</p>}
          {!!good.length && <Btn>Add {batch.length} drafts</Btn>}</Form></>}
    </div>
  );
}
