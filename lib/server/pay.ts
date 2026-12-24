import "server-only";
import Stripe from "stripe";
import { APP_URL, DEMO, Oops } from "./mode";
import { sql } from "./db";
import type { Offer, Order, Profile } from "./types";

export type Charge = { ok: true; paymentRef: string; chargeRef: string | null } | { ok: false };
export interface Payments {
  checkout(o: Order, buyer: Profile): Promise<{ ref: string; url: string }>;
  expireCheckout(ref: string): Promise<void>;
  saveCard(of: Offer, title: string, buyer: Profile): Promise<{ ref: string; url: string }>;
  chargeSaved(o: Order, of: Offer, buyer: Profile): Promise<Charge>;
  refund(paymentRef: string, cents: number, key: string): Promise<string>;
  /** fromCharge ties the transfer to the buyer's own payment, so it works before those funds settle. */
  payout(o: Order, account: string, cents: number, key: string, fromCharge: boolean): Promise<string>;
  /** Takes money back from a seller. null means their balance can't cover it. */
  clawback(o: Order, cents: number, key: string): Promise<string | null>;
  onboard(p: Profile): Promise<string>;
  ready(account: string): Promise<boolean>;
  evidence(ref: string, text: string): Promise<void>;
}

let client: Stripe | undefined;
export const stripe = () => (client ??= new Stripe(process.env.STRIPE_SECRET_KEY!, { maxNetworkRetries: 2, timeout: 20_000 }));

async function customer(p: Profile) {
  if (p.stripe_customer_id) return p.stripe_customer_id;
  const c = await stripe().customers.create({ email: p.email, name: p.display_name || undefined, metadata: { profile_id: p.id } }, { idempotencyKey: `customer:${p.id}` });
  await sql`update profiles set stripe_customer_id = ${c.id} where id = ${p.id}`;
  return c.id;
}

const live: Payments = {
  async checkout(o, buyer) {
    const line = (name: string, cents: number) => ({ quantity: 1, price_data: { currency: "cad", unit_amount: cents, product_data: { name } } });
    const s = await stripe().checkout.sessions.create({
      mode: "payment", customer: await customer(buyer), client_reference_id: o.id,
      line_items: [
        line(o.quantity > 1 ? `${o.item.title} × ${o.quantity}` : o.item.title, o.item_cents),
        ...(o.shipping_cents ? [line("Shipping", o.shipping_cents)] : []),
        ...(o.gst_cents ? [line("GST/HST", o.gst_cents)] : []),
        ...(o.pst_cents ? [line("Provincial sales tax", o.pst_cents)] : []),
      ],
      allowed_payment_method_types: ["card"],
      payment_intent_data: { transfer_group: o.id, metadata: { order_id: o.id }, description: `Order ${o.number}` },
      metadata: { order_id: o.id },
      expires_at: Math.max(Math.floor(o.hold_expires_at!.getTime() / 1000), Math.ceil(Date.now() / 1000) + 1805),
      success_url: `${APP_URL}/orders/${o.id}?paid=1`, cancel_url: `${APP_URL}/orders/${o.id}`,
    });
    return { ref: s.id, url: s.url! };
  },
  async expireCheckout(ref) {
    // Already paid or already expired: the webhook settles what happens next.
    await stripe().checkout.sessions.expire(ref).catch((e) => { if (!(e instanceof Stripe.errors.StripeInvalidRequestError)) throw e; });
  },
  async saveCard(of, title, buyer) {
    const s = await stripe().checkout.sessions.create({
      mode: "setup", currency: "cad", customer: await customer(buyer), allowed_payment_method_types: ["card"],
      metadata: { offer_id: of.id }, setup_intent_data: { metadata: { offer_id: of.id } },
      custom_text: { submit: { message: of.kind === "bid" ? `Nothing is charged now. If you win "${title}", this card is charged when the auction ends.` : `Nothing is charged now. If the seller accepts your offer for "${title}", this card is charged.` } },
      success_url: `${APP_URL}/item/${of.listing_id}?sent=1`, cancel_url: `${APP_URL}/item/${of.listing_id}`,
    });
    return { ref: s.id, url: s.url! };
  },
  async chargeSaved(o, of, buyer) {
    try {
      const pi = await stripe().paymentIntents.create({
        amount: o.total_cents, currency: "cad", customer: await customer(buyer), payment_method: of.payment_method_id!,
        off_session: true, confirm: true, transfer_group: o.id, metadata: { order_id: o.id }, description: `Order ${o.number}`,
      }, { idempotencyKey: `charge:${o.id}` });
      return pi.status === "succeeded" ? { ok: true, paymentRef: pi.id, chargeRef: pi.latest_charge as string } : { ok: false };
    } catch (e) {
      if (e instanceof Stripe.errors.StripeCardError) return { ok: false };
      throw e;
    }
  },
  async refund(paymentRef, cents, key) {
    return (await stripe().refunds.create({ payment_intent: paymentRef, amount: cents }, { idempotencyKey: key })).id;
  },
  async payout(o, account, cents, key, fromCharge) {
    return (await stripe().transfers.create({
      amount: cents, currency: "cad", destination: account, transfer_group: o.id, metadata: { order_id: o.id },
      ...(fromCharge && o.charge_ref ? { source_transaction: o.charge_ref } : {}),
    }, { idempotencyKey: key })).id;
  },
  async clawback(o, cents, key) {
    const { data } = await stripe().transfers.list({ transfer_group: o.id, limit: 10 });
    const t = data.find((x) => x.amount - x.amount_reversed >= cents);
    if (!t) return null;
    try { return (await stripe().transfers.createReversal(t.id, { amount: cents }, { idempotencyKey: key })).id; }
    catch (e) { if (e instanceof Stripe.errors.StripeInvalidRequestError) return null; throw e; }
  },
  async onboard(p) {
    let acct = p.stripe_account_id;
    if (!acct) {
      acct = (await stripe().accounts.create({
        country: "CA", email: p.email, default_currency: "cad",
        controller: { fees: { payer: "application" }, losses: { payments: "application" }, stripe_dashboard: { type: "express" }, requirement_collection: "stripe" },
        capabilities: { transfers: { requested: true } }, metadata: { profile_id: p.id },
      }, { idempotencyKey: `account:${p.id}` })).id;
      await sql`update profiles set stripe_account_id = ${acct} where id = ${p.id}`;
    }
    return (await stripe().accountLinks.create({ account: acct, type: "account_onboarding", refresh_url: `${APP_URL}/account?payouts=retry`, return_url: `${APP_URL}/account?payouts=back` })).url;
  },
  async ready(account) {
    const a = await stripe().accounts.retrieve(account);
    return a.capabilities?.transfers === "active" && !!a.payouts_enabled;
  },
  async evidence(ref, text) {
    // Saved but not submitted: a person checks it in Stripe, because a bank accepts evidence only once.
    await stripe().disputes.update(ref, { evidence: { uncategorized_text: text.slice(0, 20_000) }, submit: false });
  },
};

const demo: Payments = {
  checkout: async (o) => ({ ref: `demo_cs_${o.id}`, url: `${APP_URL}/demo/pay/${o.id}` }),
  expireCheckout: async () => {},
  saveCard: async (of) => ({ ref: `demo_seti_${of.id}`, url: `${APP_URL}/demo/card/${of.id}` }),
  chargeSaved: async (o, of) => (of.payment_method_id === "demo_declines" ? { ok: false } : { ok: true, paymentRef: `demo_pi_${o.id}`, chargeRef: `demo_ch_${o.id}` }),
  refund: async (_r, _c, key) => `demo_re_${key}`,
  payout: async (_o, _a, _c, key) => `demo_tr_${key}`,
  clawback: async (_o, _c, key) => `demo_trr_${key}`,
  onboard: async () => `${APP_URL}/demo/onboard`,
  ready: async () => true,
  evidence: async () => {},
};

export function pay(): Payments {
  if (DEMO) return demo;
  if (!process.env.STRIPE_SECRET_KEY) throw new Oops("Payments aren't switched on yet.");
  return live;
}
