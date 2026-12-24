import type Stripe from "stripe";
import { sql } from "@/lib/server/db";
import { cardSaved, chargeback, markPaid } from "@/lib/server/engine";
import { pay, stripe } from "@/lib/server/pay";
export const maxDuration = 60;
const id = (x: string | { id: string } | null | undefined) => (typeof x === "string" ? x : x?.id);

export async function POST(req: Request) {
  const body = await req.text(), sig = req.headers.get("stripe-signature") ?? "";
  let ev: Stripe.Event | undefined;
  // Two endpoints in Stripe (your account, and connected accounts) each have their own secret.
  for (const secret of [process.env.STRIPE_WEBHOOK_SECRET, process.env.STRIPE_CONNECT_WEBHOOK_SECRET]) if (secret && !ev) try { ev = stripe().webhooks.constructEvent(body, sig, secret); } catch { /* try the other */ }
  if (!ev) return new Response("bad signature", { status: 400 });
  const [seen] = await sql`insert into webhook_events (id) values (${ev.id}) on conflict (id) do update set id = excluded.id returning done_at`;
  if (seen.done_at) return Response.json({ ok: true });
  await handle(ev);                                                // an error here is a 500, so Stripe sends it again
  await sql`update webhook_events set done_at = now() where id = ${ev.id}`;
  return Response.json({ ok: true });
}
async function handle(ev: Stripe.Event) {
  switch (ev.type) {
    case "checkout.session.completed": {
      const s = ev.data.object;
      if (s.mode === "setup" && s.metadata?.offer_id) {
        const si = await stripe().setupIntents.retrieve(id(s.setup_intent)!);
        if (id(si.payment_method)) await cardSaved(s.metadata.offer_id, id(si.payment_method)!);
      }
      return;
    }
    case "payment_intent.succeeded": {
      const p = ev.data.object;
      if (p.metadata?.order_id) await markPaid(p.metadata.order_id, p.id, id(p.latest_charge) ?? null);
      return;
    }
    case "charge.dispute.created": case "charge.dispute.closed": {
      const d = ev.data.object, pi = id(d.payment_intent);
      if (pi) await chargeback(pi, d.id, ev.type === "charge.dispute.created" ? "open" : d.status === "lost" ? "lost" : "won");
      return;
    }
    case "account.updated": {
      const a = ev.data.object;
      await sql`update profiles set payouts_ready = ${await pay().ready(a.id)} where stripe_account_id = ${a.id}`;
    }
  }
}
