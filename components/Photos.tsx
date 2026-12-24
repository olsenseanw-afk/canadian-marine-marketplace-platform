"use client";
import { useState } from "react";
/** Shrinks each photo on the phone first. That also strips the GPS location phones hide inside photos. */
async function shrink(f: File): Promise<Blob> {
  const img = await createImageBitmap(f, { imageOrientation: "from-image" });
  const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error())), "image/jpeg", 0.85));
}
export function Photos({ initial = [], max = 10, label = "Add photos", onChange }: { initial?: string[]; max?: number; label?: string; onChange?: (n: number) => void }) {
  const [urls, setUrls] = useState(initial), [busy, setBusy] = useState(0), [err, setErr] = useState("");
  const set = (u: string[]) => { setUrls(u); onChange?.(u.length); };
  async function add(files: FileList | null) {
    setErr(""); let now = urls;
    for (const f of Array.from(files ?? []).slice(0, max - urls.length)) {
      setBusy((n) => n + 1);
      try {
        const r = await fetch("/api/upload", { method: "POST", body: await shrink(f).catch(() => { throw new Error("That file isn't a photo we can read. Try a JPEG."); }) });
        const j = await r.json(); if (!r.ok) throw new Error(j.error);
        now = [...now, j.url]; set(now);
      } catch (e) { setErr((e as Error).message || "The photo didn't upload. Please try again."); }
      setBusy((n) => n - 1);
    }
  }
  return (
    <div>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        {urls.map((u, i) => (
          <div key={u} className="relative aspect-square overflow-hidden rounded-xl bg-foam">
            <img src={u} alt={`Photo ${i + 1}`} className="size-full object-cover" /><input type="hidden" name="photos" value={u} />
            <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => set(urls.filter((x) => x !== u))} className="absolute right-1 top-1 grid size-11 place-items-center rounded-full bg-white text-xl font-bold text-ink">×</button>
          </div>
        ))}
        {urls.length < max && (
          <label className="grid aspect-square cursor-pointer place-items-center rounded-xl border-2 border-dashed border-sea p-2 text-center font-bold text-sea hover:bg-foam focus-within:outline-3 focus-within:outline-buoy">
            {busy ? "Adding…" : label}<input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
          </label>
        )}
      </div>
      {err && <p role="alert" className="mt-2 text-buoyd">{err}</p>}
    </div>
  );
}
