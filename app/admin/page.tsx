import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { adminDo } from "@/app/actions";
import { Btn, Form } from "@/components/Form";
import { REASONS } from "@/lib/config";
import { dayTime, money } from "@/lib/domain";
import { mustMe } from "@/lib/server/auth";
import { sql } from "@/lib/server/db";
import type { Job } from "@/lib/server/types";
export const metadata: Metadata = { title: "Staff" };
export default async function Page() {
  const p = await mustMe("/admin"); if (!p.is_admin) notFound();
  const [cases, banks, reps, stuck, people, [m]] = await Promise.all([
    sql<{ order_id: string; reason: string; number: string; title: string; total_cents: number; created_at: Date }[]>`select pr.order_id, pr.reason, o.number, o.item->>'title' title, o.total_cents, pr.created_at from problems pr join orders o on o.id = pr.order_id where pr.status = 'with_us' order by pr.created_at`,
    sql<{ id: string; number: string; title: string; total_cents: number }[]>`select id, number, item->>'title' title, total_cents from orders where chargeback_status = 'open'`,
    sql<{ id: string; title: string; n: number; why: string }[]>`select l.id, l.title, count(*)::int n, string_agg(r.reason || coalesce(': ' || nullif(r.details,''), ''), '; ') why from reports r join listings l on l.id = r.listing_id where r.closed_at is null group by l.id order by n desc`,
    sql<(Job & { number: string })[]>`select j.*, o.number from money_jobs j join orders o on o.id = j.order_id where j.status = 'failed' or (j.status = 'queued' and j.attempts > 2) order by j.created_at`,
    sql<{ id: string; name: string; email: string; suspended_at: Date | null; owed: number; strikes: number }[]>`select p.id, coalesce(business_name, display_name) name, email, suspended_at, balance_owed_cents owed, (select count(*)::int from strikes s where s.profile_id = p.id) strikes from profiles p where suspended_at is not null or balance_owed_cents > 0 or exists (select 1 from strikes s where s.profile_id = p.id) order by suspended_at nulls last limit 100`,
    sql<{ sold: number; fees: number; held: number; labels: number }[]>`select coalesce(sum(item_cents) filter (where status = 'completed'),0)::int sold, coalesce(sum(fee_cents) filter (where status = 'completed'),0)::int fees, coalesce(sum(total_cents) filter (where status in ('paid','shipped','delivered','problem')),0)::int held, coalesce(sum(shipping_cents - label_cents) filter (where label_cents is not null),0)::int labels from orders`]);
  const fig = (a: string, b: number) => <div><p className="font-head text-3xl font-bold">{money(b)}</p><p className="hint">{a}</p></div>;
  const li = "flex flex-wrap items-center justify-between gap-3 border-t-2 border-line py-3", id = (v: string) => <input type="hidden" name="id" value={v} />, none = <p className="mt-2 text-soft">Nothing waiting.</p>;
  return <div className="wrap pt-8"><h1>Staff</h1>
    <div className="mt-6 grid grid-cols-2 gap-6 sm:grid-cols-4">{fig("sold", m.sold)}{fig("our fees, before card costs", m.fees)}{fig("held for buyers and sellers", m.held)}{fig("shipping charged less labels", m.labels)}</div>
    <section className="mt-10"><h2>Decide these</h2>{cases.length ? <ul className="mt-2">{cases.map((c) => <li key={c.order_id} className={li}><span><Link href={`/orders/${c.order_id}`}>Order {c.number}: {c.title}</Link><br />{REASONS[c.reason]}, {money(c.total_cents)}</span><span className="hint">Since {dayTime(c.created_at)}</span></li>)}</ul> : none}</section>
    <section className="mt-10"><h2>Bank disputes</h2><p className="hint">Our records are already attached in Stripe. Check them, then submit there before the deadline.</p>{banks.length ? <ul className="mt-2">{banks.map((c) => <li key={c.id} className={li}><Link href={`/orders/${c.id}`}>Order {c.number}: {c.title}</Link>{money(c.total_cents)}</li>)}</ul> : none}</section>
    <section className="mt-10"><h2>Reported listings</h2>{reps.length ? <ul className="mt-2">{reps.map((r) => <li key={r.id} className={li}><span><Link href={`/item/${r.id}`}>{r.title}</Link><br />{r.n} report{r.n > 1 && "s"}. {r.why}</span><Form action={adminDo} className="flex flex-wrap gap-3">{id(r.id)}<Btn name="do" value="take_down">Take down</Btn><Btn name="do" value="dismiss" className="btn alt">It’s fine</Btn></Form></li>)}</ul> : none}</section>
    <section className="mt-10"><h2>Money that didn’t move</h2>{stuck.length ? <ul className="mt-2">{stuck.map((j) => <li key={j.id} className={li}><span>Order {j.number}: {j.kind.replace("_", " ")} of {money(j.amount_cents)}<br /><span className="hint">{j.last_error}</span></span>{j.status === "failed" && <Form action={adminDo}>{id(j.id)}<Btn name="do" value="retry" className="btn alt">Try again</Btn></Form>}</li>)}</ul> : none}</section>
    <section className="mt-10"><h2>Sellers to watch</h2>{people.length ? <ul className="mt-2">{people.map((u) => <li key={u.id} className={li}><span><strong>{u.name}</strong>, {u.email}<br />{u.strikes} failed sales, owes {money(u.owed)}{u.suspended_at && ", paused"}</span><Form action={adminDo} className="flex flex-wrap items-end gap-3">{id(u.id)}<label className="w-32 text-base">Carrier charge<input name="amount" inputMode="decimal" placeholder="$" /></label><Btn name="do" value="owes" className="btn alt">Add</Btn><Btn name="do" value={u.suspended_at ? "unpause" : "pause"} className="btn alt">{u.suspended_at ? "Let them sell" : "Pause"}</Btn></Form></li>)}</ul> : none}</section></div>;
}
