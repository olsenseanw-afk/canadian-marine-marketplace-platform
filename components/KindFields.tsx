"use client";
import { useState } from "react";
export function KindFields({ kind, business, gst }: { kind: string; business: string | null; gst: string | null }) {
  const [k, set] = useState(kind);
  return <><fieldset><legend>If you sell, are you a</legend><div className="mt-1 flex flex-wrap gap-6">{[["individual", "Private seller"], ["dealer", "Business"]].map(([v, t]) => <label key={v} className="flex min-h-12 items-center gap-2"><input type="radio" name="kind" value={v} checked={k === v} onChange={() => set(v)} />{t}</label>)}</div></fieldset>
    {k === "dealer" && <label>Business name<input name="business" defaultValue={business ?? ""} maxLength={80} required /></label>}
    <label>GST/HST number, if you’re registered<input name="gst" defaultValue={gst ?? ""} placeholder="123456789RT0001" /><span className="hint">With this, we add GST/HST to your sales and pass it to you to file.</span></label></>;
}
