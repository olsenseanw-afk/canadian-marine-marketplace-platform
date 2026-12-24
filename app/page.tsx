import Link from "next/link";
import { ItemCard } from "@/components/bits";
import { CATEGORIES } from "@/lib/config";
import { browse } from "@/lib/server/catalog";
import { now } from "@/lib/server/clock";
import { sql } from "@/lib/server/db";
const TYPES = [["", "All"], ["fixed", "Buy now"], ["auction", "Auctions"]], SORTS = [["", "Newest"], ["ending", "Ending soon"], ["low", "Cheapest"], ["near", "Closest"]];
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await searchParams, page = Math.min(500, Math.max(1, Math.floor(Number(s.page)) || 1));
  const cat = CATEGORIES.find((c) => c.id === s.cat), type = s.type ?? "", sort = s.sort ?? "", plain = !s.q && !cat && !s.near && !sort && !type && page === 1;
  const { items, more, area } = await browse({ q: s.q, cat: cat?.id, near: s.near, sort, type, page });
  const count = new Map((await sql<{ category: string; n: number }[]>`select l.category, count(*)::int n from listings l join profiles p on p.id = l.seller_id where l.status = 'active' and l.stock > 0 and (l.ends_at is null or l.ends_at > ${now()}) and p.payouts_ready and p.suspended_at is null group by 1`).map((r) => [r.category, r.n]));
  const link = (x: Record<string, string>) => { const u = new URLSearchParams(Object.entries({ q: s.q ?? "", cat: cat?.id ?? "", near: s.near ?? "", sort, type, ...x }).filter((e) => e[1])).toString(); return u ? "/?" + u : "/"; };
  const pick = (href: string, on: boolean, t: string, k?: number) => <Link key={href + t} href={href} aria-current={on ? "true" : undefined} className={`flex min-h-10 items-center justify-between gap-3 no-underline hover:underline ${on ? "font-bold text-ink" : "text-sea"}`}><span>{t}</span>{k !== undefined && <span className="hint">{k}</span>}</Link>;
  const filters = <>
    <h2 className="text-lg">Category</h2>
    <div className="mt-1">{pick(link({ cat: "" }), !cat, "Everything")}{CATEGORIES.filter((c) => count.get(c.id) || c === cat).map((c) => pick(link({ cat: c.id }), c === cat, c.name, count.get(c.id) ?? 0))}</div>
    <h2 className="mt-5 text-lg">How it’s sold</h2>
    <div className="mt-1">{TYPES.map(([v, t]) => pick(link({ type: v }), type === v, t))}</div>
    <form action="/" className="mt-5">{Object.entries({ q: s.q, cat: cat?.id, type, sort }).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
      <label><span className="text-lg font-bold">Your postal code</span><span className="mt-1 flex"><input name="near" defaultValue={s.near} placeholder="L9Y" maxLength={7} autoComplete="postal-code" className="!mt-0 !rounded-r-none !border-r-0" /><button className="btn alt !rounded-l-none">Go</button></span></label><p className="hint mt-1">Shows how far away things are.</p></form></>;
  return (
    <div className="wrap pt-4 lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-10 lg:pt-6">
      <aside className="hidden lg:block" aria-label="Filters">{filters}</aside>
      <section id="items" className="min-w-0">
        {plain && <p className="mb-4 max-w-3xl text-lg leading-snug">Boat parts and gear from people and dealers in Ontario. We hold your money until you’ve checked what you bought. <Link href="/how">How it works</Link></p>}
        <h1>{s.q ? `Results for “${s.q}”` : cat ? cat.name : type === "auction" ? "Auctions" : "For sale now"}</h1>
        <nav aria-label="Sort" className="mt-1 flex flex-wrap gap-x-4 text-base sm:gap-x-5">{SORTS.map(([v, t]) => <Link key={v} href={link({ sort: v })} aria-current={sort === v ? "true" : undefined} className={`inline-flex min-h-11 items-center border-b-3 no-underline ${sort === v ? "border-ink font-bold text-ink" : "border-transparent text-sea hover:underline"}`}>{t}</Link>)}</nav>
        <details className="border-t border-line lg:hidden"><summary className="justify-between text-sea"><span>Filter by category, type or distance{(cat || type || s.near) && <strong className="text-ink"> (on)</strong>}</span><span aria-hidden="true" className="text-2xl leading-none">+</span></summary><div className="pb-5">{filters}</div></details>
        {s.near && !area && <p className="mt-4 text-buoyd">We don’t recognise that postal code. Try the first three characters, like L9Y.</p>}
        {sort === "near" && !s.near && <p className="mt-4 text-buoyd">Add your postal code to see what’s closest.</p>}
        <div className="grid-items sm:mt-4">{items.map((l) => <ItemCard key={l.id} l={l} />)}</div>
        {!items.length && <div className="mt-8 max-w-xl"><h2>Nothing matches</h2><p className="mt-2">Try fewer words, or just the part number. <Link href="/">See everything</Link></p></div>}
        {(page > 1 || more) && <p className="mt-10 flex gap-3">{page > 1 && <Link className="btn alt" href={link({ page: String(page - 1) })}>Back</Link>}{more && <Link className="btn alt" href={link({ page: String(page + 1) })}>More items</Link>}</p>}
      </section>
    </div>
  );
}
