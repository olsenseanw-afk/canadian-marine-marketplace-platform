import Link from "next/link";
import type { Card } from "@/lib/server/catalog";
import { money } from "@/lib/domain";
import { now } from "@/lib/server/clock";

export function until(d: Date) {
  const h = Math.max(0, (d.getTime() - now().getTime()) / 36e5);
  return h < 1 ? "in under an hour" : h < 24 ? `in ${Math.round(h)} hour${Math.round(h) === 1 ? "" : "s"}` : `in ${Math.round(h / 24)} day${Math.round(h / 24) === 1 ? "" : "s"}`;
}
const n = (k: number, w: string) => `${k} ${w}${k === 1 ? "" : "s"}`;
export function ItemCard({ l }: { l: Card }) {
  return (
    <Link href={`/item/${l.id}`} className="group block min-w-0 no-underline text-ink">
      <div className="aspect-square overflow-hidden rounded-2xl bg-foam"><img src={l.photos[0]} alt="" loading="lazy" className="size-full object-cover transition-transform group-hover:scale-[1.03]" /></div>
      <p className="mt-2 line-clamp-2 leading-snug group-hover:underline">{l.title}</p>
      <p className="font-head text-2xl font-bold">{money(l.price)}</p>
      <p className="text-base leading-snug">{l.format === "auction" ? <span className="text-buoyd">{n(l.bids, "bid")}, ends {until(l.ends_at!)}</span> : l.offers_ok ? "Buy now or make an offer" : "Buy now"}</p>
      <p className="hint leading-snug">{l.km != null ? `${l.city}, ${l.km} km away` : l.city}{!l.ships && ". Pickup only"}</p>
    </Link>
  );
}
