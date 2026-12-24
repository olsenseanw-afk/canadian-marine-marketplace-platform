"use client";
import { useState } from "react";
export function Gallery({ photos, title }: { photos: string[]; title: string }) {
  const [i, set] = useState(0);
  return <div className="min-w-0"><div className="aspect-[4/3] overflow-hidden rounded-2xl bg-foam"><img src={photos[i]} alt={title} className="size-full object-contain" /></div>
    {photos.length > 1 && <div className="mt-3 flex flex-wrap gap-2">{photos.map((p, k) => <button key={p} onClick={() => set(k)} aria-label={`Photo ${k + 1}`} aria-pressed={k === i} className={`size-16 overflow-hidden rounded-lg border-3 ${k === i ? "border-sea" : "border-transparent"}`}><img src={p} alt="" className="size-full object-cover" /></button>)}</div>}</div>;
}
