import Link from "next/link";
import { ItemCard } from "@/components/bits";
import { CATEGORIES, TAGLINE } from "@/lib/config";
import { browse } from "@/lib/server/catalog";
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await searchParams, page = Math.min(500, Math.max(1, Math.floor(Number(s.page)) || 1));
  const cat = CATEGORIES.some((c) => c.id === s.cat) ? s.cat : undefined, plain = !s.q && !cat && !s.near && !s.sort && !s.type && page === 1;
  const { items, more, area } = await browse({ q: s.q, cat, near: s.near, sort: s.sort, type: s.type, page });
  const link = (n: number) => "/?" + new URLSearchParams(Object.entries({ q: s.q, cat, near: s.near, sort: s.sort, type: s.type, page: String(n) }).filter((e): e is [string, string] => !!e[1]));
  return (
    <>
      <section className={plain ? "bg-deep text-white" : "bg-foam"}><div className={`wrap ${plain ? "py-8 md:py-12" : "py-5"}`}>
        {plain ? <><h1 className="max-w-2xl text-4xl sm:text-5xl">{TAGLINE}</h1><p className="mt-3 max-w-xl text-xl">Buy it now, make an offer or bid. We hold your money until you’ve checked it.</p></> : <h1 className="sr-only">Search</h1>}
        <form className={`grid grid-cols-2 gap-3 sm:grid-cols-[2fr_1.2fr_.8fr_1fr_1.2fr_auto] sm:items-end [&_input]:text-ink [&_select]:text-ink max-sm:[&>*:nth-child(1)]:col-span-2 max-sm:[&>button]:col-span-2 ${plain ? "mt-6" : ""}`}>
          <label>What are you looking for?<input name="q" type="search" defaultValue={s.q} placeholder="Part number, brand or item" /></label>
          <label>Category<select name="cat" defaultValue={cat ?? ""}><option value="">Everything</option>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Postal code<input name="near" defaultValue={s.near} placeholder="L9Y" maxLength={7} autoComplete="postal-code" /></label>
          <label>Type<select name="type" defaultValue={s.type ?? ""}><option value="">All</option><option value="fixed">Buy now</option><option value="auction">Auctions</option></select></label>
          <label>Show first<select name="sort" defaultValue={s.sort ?? ""}><option value="">Newest</option><option value="ending">Ending soon</option><option value="low">Lowest price</option><option value="near">Closest</option></select></label>
          <button className="btn go">Search</button>
        </form></div></section>
      <section id="items" className="wrap">
        {plain && <nav aria-label="Categories" className="mt-6 hidden flex-wrap gap-2 sm:flex">{CATEGORIES.map((c) => <Link key={c.id} href={`/?cat=${c.id}`} className="inline-flex min-h-11 items-center rounded-full bg-foam px-4 text-base text-deep no-underline hover:bg-shallow">{c.name}</Link>)}</nav>}
        {s.near && !area && <p className="mt-4 text-buoyd">We don’t recognise that postal code. Try the first three characters, like L9Y.</p>}
        {s.sort === "near" && !s.near && <p className="mt-4 text-buoyd">Add your postal code to see what’s closest.</p>}
        <div className="grid-items mt-8">{items.map((l) => <ItemCard key={l.id} l={l} />)}</div>
        {!items.length && <div className="panel mt-8 max-w-xl"><h2>Nothing here yet</h2><p className="mt-2">Try fewer words, or just the part number. <Link href="/">See everything</Link></p></div>}
        <p className="mt-10 flex gap-3">{page > 1 && <Link className="btn alt" href={link(page - 1)}>Back</Link>}{more && <Link className="btn alt" href={link(page + 1)}>More items</Link>}</p>
      </section>
    </>
  );
}
