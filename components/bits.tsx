import Link from "next/link";
import type { Card } from "@/lib/server/catalog";
import { CONDITIONS } from "@/lib/config";
import { money } from "@/lib/domain";
import { now } from "@/lib/server/clock";

export function until(d: Date) {
  const h = Math.max(0, (d.getTime() - now().getTime()) / 36e5);
  return h < 1 ? "in under an hour" : h < 24 ? `in ${Math.round(h)} hour${Math.round(h) === 1 ? "" : "s"}` : `in ${Math.round(h / 24)} day${Math.round(h / 24) === 1 ? "" : "s"}`;
}
const n = (k: number, w: string) => `${k} ${w}${k === 1 ? "" : "s"}`;
export function ItemCard({ l }: { l: Card }) {
  return (
    <Link href={`/item/${l.id}`} className="group grid min-w-0 grid-cols-[8.5rem_1fr] gap-x-4 border-t border-line py-3 text-ink no-underline sm:block sm:border-0 sm:py-0">
      <img src={l.photos[0]} alt="" loading="lazy" className="aspect-square w-full bg-foam object-cover" />
      <div className="min-w-0 sm:mt-2">
        <p className="line-clamp-3 leading-snug text-sea group-hover:underline sm:line-clamp-2">{l.title}</p>
        <p className="mt-1 text-xl font-bold leading-tight">{money(l.price)}</p>
        <p className="text-base leading-snug">{l.format === "auction" ? <>{n(l.bids, "bid")}, <span className="text-buoyd">ends {until(l.ends_at!)}</span></> : l.offers_ok ? "or best offer" : "Buy now"}</p>
        <p className="hint leading-snug">{CONDITIONS[l.condition]}. {l.km != null ? `${l.city}, ${l.km} km` : l.city}{!l.ships && ", pickup only"}</p>
      </div>
    </Link>
  );
}
