import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Checkout } from "@/components/Checkout";
import { MIN_PRICE, PROVINCES } from "@/lib/config";
import { mustMe } from "@/lib/server/auth";
import { publicView } from "@/lib/server/catalog";
import { now } from "@/lib/server/clock";
import { sql } from "@/lib/server/db";
import { minBid, profile } from "@/lib/server/engine";
import type { Listing } from "@/lib/server/types";
export const metadata: Metadata = { title: "Checkout" };
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ offer?: string }> }) {
  const { id } = await params, offer = !!(await searchParams).offer;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const p = await mustMe(`/buy/${id}${offer ? "?offer=1" : ""}`);
  const [raw] = await sql<Listing[]>`select * from listings where id = ${id}`;
  if (!raw || raw.status !== "active" || (raw.ends_at && raw.ends_at <= now()) || (raw.format === "auction" && !offer) || (offer && raw.format === "fixed" && !raw.offers_ok) || raw.seller_id === p.id || !raw.stock) redirect(`/item/${id}`);
  const seller = await profile(sql, raw.seller_id), l = publicView(raw), t = PROVINCES[seller.province!];
  return <div className="narrow pt-8"><Link href={`/item/${id}`}>Back to the item</Link><h1 className="mt-3">{!offer ? "Buy now" : raw.format === "auction" ? "Place a bid" : "Make an offer"}</h1>
    <div className="mt-4 flex items-center gap-4"><img src={l.photos[0]} alt="" className="size-20 rounded-xl object-cover" /><p className="leading-snug"><strong>{l.title}</strong></p></div>
    <Checkout mode={!offer ? "buy" : raw.format === "auction" ? "bid" : "offer"} least={raw.format === "auction" ? minBid(raw) : MIN_PRICE} id={id} price={l.price} stock={l.stock} ships={l.ships} pickup={l.pickup} city={l.city!} returns={l.returns_ok}
      here={{ gst: seller.gst_number ? t.gst : 0, pst: process.env.COLLECT_PST === "1" ? t.pst : 0 }} address={{ name: p.display_name, phone: p.phone, line1: p.line1, line2: p.line2, city: p.city, postal: p.postal_code }} /></div>;
}
