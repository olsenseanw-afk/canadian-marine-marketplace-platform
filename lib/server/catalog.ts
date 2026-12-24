import "server-only";
import { areaOf, km } from "../geo";
import { now } from "./clock";
import { sql } from "./db";
import type { Listing } from "./types";

/** What a buyer may see. The serial number and the seller's own stock number stay behind. */
export function publicView(l: Listing, near?: { lat: number; lng: number } | null) {
  const { serial_number, sku: _s, lat, lng, ...rest } = l;
  return { ...rest, price: l.price_cents, has_serial: !!serial_number, km: near && lat != null && lng != null ? km(near, { lat, lng }) : null };
}
export type Card = ReturnType<typeof publicView>;

export type Search = { q?: string; cat?: string; near?: string; sort?: string; type?: string; page?: number };
export const PAGE = 24;
export async function browse(s: Search) {
  const area = areaOf(s.near), t = now(), q = (s.q ?? "").trim().slice(0, 100);
  const like = "%" + q.replace(/[\\%_]/g, "\\$&") + "%";
  const dist = area ? sql`((l.lat - ${area.lat}) ^ 2 + ((l.lng - ${area.lng}) * cos(radians(${area.lat}))) ^ 2)` : sql`0`;
  const order = s.sort === "near" && area ? sql`${dist}, l.id` : s.sort === "low" ? sql`l.price_cents, l.id` : s.sort === "ending" ? sql`l.ends_at nulls last, l.id` : sql`l.starts_at desc, l.id`;
  const rows = await sql<Listing[]>`select l.* from listings l join profiles p on p.id = l.seller_id
    where l.status = 'active' and l.stock > 0 and (l.ends_at is null or l.ends_at > ${t}) and p.suspended_at is null and p.payouts_ready
      ${q ? sql`and (l.search @@ websearch_to_tsquery('english', ${q}) or l.part_number ilike ${like} or l.title ilike ${like})` : sql``}
      ${s.type === "auction" || s.type === "fixed" ? sql`and l.format = ${s.type}` : sql``}
      ${s.cat ? sql`and l.category = ${s.cat}` : sql``}
    order by ${order} limit ${PAGE + 1} offset ${((s.page ?? 1) - 1) * PAGE}`;
  return { items: rows.slice(0, PAGE).map((l) => publicView(l, area)), more: rows.length > PAGE, area };
}
export type SellerFacts = { id: string; name: string; dealer: boolean; since: Date; sold: number; good: number; rated: number; registered: boolean; province: string; ok: boolean };
export async function sellerFacts(id: string): Promise<SellerFacts> {
  const [r] = await sql<SellerFacts[]>`select p.id, coalesce(nullif(p.business_name,''), nullif(split_part(p.display_name,' ',1),''), 'Seller') name, p.kind = 'dealer' dealer, p.created_at since, p.gst_number is not null registered, p.province, (p.suspended_at is null and p.payouts_ready) ok,
    (select count(*)::int from orders o where o.seller_id = p.id and o.status = 'completed') sold,
    (select count(*)::int from ratings r where r.seller_id = p.id and good) good, (select count(*)::int from ratings r where r.seller_id = p.id) rated
    from profiles p where p.id = ${id}`;
  return r;
}
