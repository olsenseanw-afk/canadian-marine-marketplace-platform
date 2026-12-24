import "server-only";
import { randomInt } from "node:crypto";
import * as C from "../config";
import { addBusinessDays, bidPrice, day, dayTime, endOfDay, feeOn, increment, money, taxOn } from "../domain";
import { DAY, HOUR, MIN, now, plus } from "./clock";
import { sql, type Tx } from "./db";
import { APP_URL, DEMO, Oops } from "./mode";
import { pay } from "./pay";
import * as ship from "./ship";
import type { Address, Item, Job, Listing, Offer, Order, Problem, Profile } from "./types";

// Rules for this file:
//  1. Lock order is always listing, then order, then profile. That is what prevents deadlocks.
//     Always "for no key update": a plain "for update" fights with the foreign-key locks that inserts take.
//  2. Nothing calls Stripe or Shippo inside a transaction that decides something.
//  3. Money moves only by adding a money_jobs row in the same transaction as the decision.

const collectPst = () => process.env.COLLECT_PST === "1";
export const sellerAddress = (p: Profile): Address => ({ name: p.business_name || p.display_name, phone: p.phone ?? "", line1: p.line1 ?? "", line2: p.line2 ?? "", city: p.city ?? "", province: p.province ?? "", postal: p.postal_code ?? "" });
export const sellerName = (p: { business_name: string | null; display_name: string }) => p.business_name || p.display_name;

export async function tell(tx: Tx | typeof sql, to: string, title: string, body: string, href: string) {
  await tx`insert into notifications (profile_id, title, body, href, created_at) values (${to}, ${title}, ${body}, ${href}, ${now()})`;
}
const link = (o: { id: string }) => `/orders/${o.id}`;

async function lockListing(tx: Tx, id: string) {
  const [l] = await tx<Listing[]>`select * from listings where id = ${id} for no key update`;
  if (!l) throw new Oops("That listing no longer exists.");
  return l;
}
async function lockOrder(tx: Tx, id: string) {
  const [r] = await tx<{ listing_id: string }[]>`select listing_id from orders where id = ${id}`;
  if (!r) throw new Oops("That order doesn't exist.");
  const l = await lockListing(tx, r.listing_id);
  const [o] = await tx<Order[]>`select * from orders where id = ${id} for no key update`;
  return { l, o };
}
export async function profile(tx: Tx | typeof sql, id: string) {
  const [p] = await tx<Profile[]>`select * from profiles where id = ${id}`;
  return p;
}
async function job(tx: Tx, o: Order, kind: Job["kind"], reason: string, cents: number, paymentRef = o.payment_ref) {
  if (cents <= 0 && kind !== "void_label") return;
  await tx`insert into money_jobs (order_id, kind, reason, amount_cents, payment_ref, next_try_at, created_at)
    values (${o.id}, ${kind}, ${reason}, ${cents}, ${paymentRef}, ${now()}, ${now()}) on conflict (order_id, kind, reason) do nothing`;
}
async function book(tx: Tx, kind: string, cents: number, orderId: string | null, profileId: string | null, note = "") {
  await tx`insert into ledger (order_id, profile_id, kind, amount_cents, note, at) values (${orderId}, ${profileId}, ${kind}, ${cents}, ${note}, ${now()})`;
}
async function owe(tx: Tx, o: Order, cents: number, note: string) {
  if (cents <= 0) return;
  await tx`update profiles set balance_owed_cents = balance_owed_cents + ${cents} where id = ${o.seller_id}`;
  await book(tx, "seller_owes", cents, o.id, o.seller_id, note);
}
async function strike(tx: Tx, o: Order, reason: string) {
  await tx`insert into strikes (profile_id, order_id, reason, at) values (${o.seller_id}, ${o.id}, ${reason}, ${now()}) on conflict do nothing`;
  const [{ n }] = await tx<{ n: number }[]>`select count(*)::int n from strikes where profile_id = ${o.seller_id} and at > ${plus(-90 * DAY)}`;
  if (n >= C.STRIKES_TO_SUSPEND) {
    const r = await tx`update profiles set suspended_at = ${now()} where id = ${o.seller_id} and suspended_at is null`;
    if (r.count) await tell(tx, o.seller_id, "Selling is paused", `You've had ${n} failed sales in 90 days. Your listings are hidden until we've talked. Reply to this email.`, "/sell");
  }
}

// ───────────────────────── Getting an order started

function draftOrder(l: Listing, seller: Profile, unit: number, quantity: number, fulfilment: "ship" | "pickup", address: Address | null, shipping: number) {
  const item_cents = unit * quantity;
  const where = fulfilment === "ship" ? address!.province : seller.province!;
  const t = taxOn(item_cents, shipping, where, !!seller.gst_number, collectPst());
  const item: Item = { title: l.title, description: l.description, condition: l.condition, category: l.category, brand: l.brand, part_number: l.part_number, fits: l.fits, photos: l.photos, returns_ok: l.returns_ok, serial_number: l.serial_number, weight_g: l.weight_g, length_cm: l.length_cm, width_cm: l.width_cm, height_cm: l.height_cm, price_cents: unit };
  return { item, item_cents, shipping_cents: shipping, gst_cents: t.gst, pst_cents: t.pst, total_cents: item_cents + shipping + t.gst + t.pst, fee_cents: feeOn(item_cents) };
}
export function preview(l: Listing, seller: Profile, unit: number, quantity: number, fulfilment: "ship" | "pickup", province: string, shipping: number) {
  return draftOrder(l, seller, unit, quantity, fulfilment, { province } as Address, shipping);
}
async function insertOrder(tx: Tx, l: Listing, buyerId: string, d: ReturnType<typeof draftOrder>, x: { quantity: number; fulfilment: string; address: Address | null; service: string | null; offerId?: string; holdMs: number }) {
  const [o] = await tx<Order[]>`insert into orders ${tx({
    listing_id: l.id, buyer_id: buyerId, seller_id: l.seller_id, offer_id: x.offerId ?? null, item: tx.json(d.item as never), quantity: x.quantity,
    item_cents: d.item_cents, shipping_cents: d.shipping_cents, gst_cents: d.gst_cents, pst_cents: d.pst_cents, total_cents: d.total_cents, fee_cents: d.fee_cents,
    fulfilment: x.fulfilment, address: x.address ? tx.json(x.address as never) : null, shipping_service: x.service, hold_expires_at: plus(x.holdMs), created_at: now(),
  } as never)} returning *`;
  await tx`update listings set stock = stock - ${x.quantity} where id = ${l.id}`;
  return o;
}
const usableSeller = (s: Profile) => { if (s.suspended_at) throw new Oops("This seller isn't selling right now."); if (!s.payouts_ready) throw new Oops("This seller can't take payment right now."); };

/** "Buy now": hold the stock, then send the buyer to pay. */
export async function buyNow(buyerId: string, x: { listingId: string; quantity: number; fulfilment: "ship" | "pickup"; quoteId?: string; expected: number }) {
  const { o, stale } = await sql.begin(async (tx) => {
    const l = await lockListing(tx, x.listingId);
    if (l.status !== "active") throw new Oops("This listing has ended.");
    if (l.format !== "fixed") throw new Oops("This is an auction. Place a bid instead.");
    if (l.seller_id === buyerId) throw new Oops("This is your own listing.");
    const seller = await profile(tx, l.seller_id);
    usableSeller(seller);
    if (x.fulfilment === "ship" ? !l.ships : !l.pickup) throw new Oops(x.fulfilment === "ship" ? "This item is pickup only." : "This item ships only.");
    const [{ n }] = await tx<{ n: number }[]>`select count(*)::int n from orders where listing_id = ${l.id} and buyer_id = ${buyerId} and cancel_reason = 'hold_expired' and created_at > ${plus(-DAY)}`;
    if (n >= 3) throw new Oops("You've started and left this checkout three times today. Please try again tomorrow so others get a turn.");
    // One hold per person: starting again replaces the last one.
    const old = await tx<Order[]>`select * from orders where listing_id = ${l.id} and buyer_id = ${buyerId} and status = 'pending_payment' and offer_id is null for no key update`;
    for (const h of old) {
      await tx`update orders set status = 'cancelled', cancel_reason = 'replaced' where id = ${h.id}`;
      await tx`update listings set stock = stock + ${h.quantity} where id = ${l.id}`;
      l.stock += h.quantity;
    }
    if (l.stock < x.quantity) throw new Oops(l.stock ? `Only ${l.stock} left.` : "Someone else is checking out with this right now. If they don't finish, it comes back within half an hour.");
    const unit = l.price_cents;
    if (unit > x.expected) throw new Oops("The seller has changed the price. Please check it again.");
    let address: Address | null = null, shipping = 0, service: string | null = null;
    if (x.fulfilment === "ship") {
      const [q] = await tx<{ address: Address; cents: number; service: string }[]>`select * from quotes where id = ${x.quoteId ?? null} and buyer_id = ${buyerId} and listing_id = ${l.id} and quantity = ${x.quantity} and created_at > ${plus(-DAY)}`;
      if (!q) throw new Oops("That shipping price has expired. Please get a new one.");
      if (!C.BUYER_PROVINCES.includes(q.address.province)) throw new Oops("We don't ship to that province yet.");
      ({ address, cents: shipping, service } = q);
    }
    const o = await insertOrder(tx, l, buyerId, draftOrder(l, seller, unit, x.quantity, x.fulfilment, address, shipping), { quantity: x.quantity, fulfilment: x.fulfilment, address, service, holdMs: C.HOLD_MINUTES * MIN });
    return { o, stale: old.map((h) => h.checkout_ref).filter(Boolean) as string[] };
  });
  for (const ref of stale) await pay().expireCheckout(ref).catch(() => {});
  return openCheckout(o);
}
async function openCheckout(o: Order) {
  try {
    const c = await pay().checkout(o, await profile(sql, o.buyer_id));
    await sql`update orders set checkout_ref = ${c.ref}, checkout_url = ${c.url} where id = ${o.id}`;
    return { orderId: o.id, url: c.url };
  } catch (e) { if (!o.offer_id) await release(o.id, "checkout_failed"); throw e; }
}

/** An unpaid order gives its stock back. */
export async function release(orderId: string, reason: string) {
  const o = await sql.begin(async (tx) => {
    const { l, o } = await lockOrder(tx, orderId);
    if (o.status !== "pending_payment") return null;
    if (reason === "hold_expired" && o.hold_expires_at! > now()) return null;
    await tx`update orders set status = 'cancelled', cancel_reason = ${reason} where id = ${o.id}`;
    await tx`update listings set stock = stock + ${o.quantity} where id = ${l.id}`;
    if (o.offer_id) {
      await tx`update offers set status = 'payment_failed' where id = ${o.offer_id}`;
      if (l.format === "auction") await tx`update listings set status = 'ended' where id = ${l.id} and status in ('active','sold')`;
      await tell(tx, o.buyer_id, `Not paid in time: ${o.item.title}`, "Your card didn't go through and the time to pay another way has passed. You weren't charged.", `/item/${l.id}`);
      await tell(tx, o.seller_id, `The buyer didn't pay: ${o.item.title}`, l.format === "auction" ? "You can list it again from your selling page." : "It's back on sale.", "/sell");
    }
    return o;
  });
  if (o?.checkout_ref) await pay().expireCheckout(o.checkout_ref).catch(() => {});
}

/** The payment company says an order was paid. Safe to call any number of times, in any order. */
export async function markPaid(orderId: string, paymentRef: string, chargeRef: string | null) {
  await sql.begin(async (tx) => {
    const { l, o } = await lockOrder(tx, orderId);
    if (o.payment_ref === paymentRef) return;
    if (o.payment_ref) { await job(tx, o, "refund", `duplicate:${paymentRef}`, o.total_cents, paymentRef); await book(tx, "charge", o.total_cents, o.id, o.buyer_id, "duplicate payment"); return; }
    const late = o.status === "cancelled";
    if (late && (l.stock < o.quantity || l.status !== "active")) {
      await tx`update orders set payment_ref = ${paymentRef}, charge_ref = ${chargeRef} where id = ${o.id}`;
      await book(tx, "charge", o.total_cents, o.id, o.buyer_id, "paid after the hold ran out");
      await job(tx, o, "refund", "late_payment", o.total_cents, paymentRef);
      await tell(tx, o.buyer_id, "Your payment is being refunded", `"${o.item.title}" sold to someone else before your payment arrived. We're returning all ${money(o.total_cents)}.`, link(o));
      return;
    }
    if (late) { await tx`update listings set stock = stock - ${o.quantity} where id = ${l.id}`; l.stock -= o.quantity; }
    const code = o.fulfilment === "pickup" ? String(randomInt(0, 1_000_000)).padStart(6, "0") : null;
    const by = o.fulfilment === "ship" ? endOfDay(addBusinessDays(now(), C.SHIP_BUSINESS_DAYS)) : endOfDay(plus(C.PICKUP_DAYS * DAY));
    await tx`update orders set status = 'paid', cancel_reason = null, payment_ref = ${paymentRef}, charge_ref = ${chargeRef}, paid_at = ${now()}, act_by = ${by}, pickup_code = ${code} where id = ${o.id}`;
    if (o.offer_id) await tx`update offers set status = 'won' where id = ${o.offer_id}`;
    // Buying outright ends your own offer on the same thing, so you aren't charged twice.
    else await tx`update offers set status = 'cancelled' where listing_id = ${l.id} and buyer_id = ${o.buyer_id} and status in ('needs_card','waiting','countered')`;
    await book(tx, "charge", o.total_cents, o.id, o.buyer_id);
    await soldOut(tx, l);
    await tell(tx, o.seller_id, `Sold: ${o.item.title}`, o.fulfilment === "ship" ? `${money(o.item_cents)}. Print the label and drop it off by ${day(by)}.` : `${money(o.item_cents)}, local pickup. Message the buyer to agree a time.`, link(o));
    await tell(tx, o.buyer_id, `It's yours: ${o.item.title}`, `You paid ${money(o.total_cents)}. ${o.fulfilment === "ship" ? `The seller has until ${day(by)} to ship, or you're refunded automatically.` : "Agree a pickup time in messages. Show your code only once you've looked it over."}`, link(o));
  });
}
async function soldOut(tx: Tx, l: Listing) {
  const [{ n }] = await tx<{ n: number }[]>`select count(*)::int n from orders where listing_id = ${l.id} and status = 'pending_payment'`;
  if (l.stock > 0 || n > 0) return;
  await tx`update listings set status = 'sold' where id = ${l.id} and status in ('active','ended')`;
  await closeOffers(tx, l, "sold to someone else");
}
async function closeOffers(tx: Tx, l: Listing, why: string) {
  const gone = await tx<{ buyer_id: string }[]>`update offers set status = 'lost' where listing_id = ${l.id} and status in ('needs_card','waiting','countered') returning buyer_id`;
  for (const g of gone) await tell(tx, g.buyer_id, `Missed it: ${l.title}`, `It was ${why}. You weren't charged.`, "/");
}

// ───────────────────────── Offers and bids. Both save a card first, so a yes or a win is a real sale.

const open = (l: Listing) => l.status === "active" && (!l.ends_at || l.ends_at > now());
export async function offerOrBid(buyerId: string, x: { listingId: string; cents: number; fulfilment: "ship" | "pickup"; quoteId?: string }) {
  const of = await sql.begin(async (tx) => {
    const l = await lockListing(tx, x.listingId);
    if (!open(l)) throw new Oops("This listing has ended.");
    if (l.seller_id === buyerId) throw new Oops("This is your own listing.");
    if (x.fulfilment === "ship" ? !l.ships : !l.pickup) throw new Oops("That delivery choice isn't available for this item.");
    const seller = await profile(tx, l.seller_id), bid = l.format === "auction";
    usableSeller(seller);
    if (!Number.isInteger(x.cents) || x.cents > C.MAX_PRICE) throw new Oops("Enter an amount in dollars.");
    if (bid) {
      const [mine] = await tx`select 1 from offers where listing_id = ${l.id} and buyer_id = ${buyerId} and status = 'waiting'`;
      if (mine) throw new Oops("You already have a bid here. You can raise it on the item page.");
      if (x.cents < minBid(l)) throw new Oops(`Bid ${money(minBid(l))} or more.`);
    } else {
      if (!l.offers_ok) throw new Oops("This seller isn't taking offers.");
      if (x.cents < C.MIN_PRICE) throw new Oops(`The lowest offer you can make is ${money(C.MIN_PRICE)}.`);
      if (x.cents >= l.price_cents) throw new Oops(`You can buy it now for ${money(l.price_cents)}.`);
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int n from offers where listing_id = ${l.id} and buyer_id = ${buyerId} and status in ('declined','expired','cancelled') and payment_method_id is not null and created_at > ${plus(-7 * DAY)}`;
      if (n >= 5) throw new Oops("You've made five offers on this already. You can still buy it now.");
    }
    let address: Address | null = null, shipping = 0, service: string | null = null;
    if (x.fulfilment === "ship") {
      const [q] = await tx<{ address: Address; cents: number; service: string }[]>`select * from quotes where id = ${x.quoteId ?? null} and buyer_id = ${buyerId} and listing_id = ${l.id} and quantity = 1 and created_at > ${plus(-DAY)}`;
      if (!q) throw new Oops("That shipping price has expired. Please get a new one.");
      if (!C.BUYER_PROVINCES.includes(q.address.province)) throw new Oops("We don't ship to that province yet.");
      ({ address, cents: shipping, service } = q);
    }
    const max = draftOrder(l, seller, x.cents, 1, x.fulfilment, address, shipping).total_cents;
    await tx`update offers set status = 'cancelled' where listing_id = ${l.id} and buyer_id = ${buyerId} and status in ('needs_card','waiting','countered')`;
    const [of] = await tx<(Offer & { title: string })[]>`insert into offers (listing_id, buyer_id, kind, price_cents, fulfilment, address, shipping_cents, shipping_service, max_total_cents, created_at)
      values (${l.id}, ${buyerId}, ${bid ? "bid" : "offer"}, ${x.cents}, ${x.fulfilment}, ${address ? tx.json(address as never) : null}, ${shipping}, ${service}, ${max}, ${now()}) returning *, ${l.title}::text title`;
    return of;
  });
  const s = await pay().saveCard(of, of.title, await profile(sql, buyerId));
  await sql`update offers set setup_ref = ${s.ref} where id = ${of.id}`;
  return s.url;
}
export const minBid = (l: Pick<Listing, "bids" | "price_cents" | "start_cents">) => (l.bids ? l.price_cents + increment(l.price_cents) : l.start_cents!);

/** The card is saved, so the offer or bid now counts. */
export async function cardSaved(offerId: string, paymentMethod: string) {
  await sql.begin(async (tx) => {
    const [ref] = await tx<Offer[]>`select * from offers where id = ${offerId}`;
    if (!ref) return;
    const l = await lockListing(tx, ref.listing_id);
    const [of] = await tx<Offer[]>`select * from offers where id = ${offerId} and status = 'needs_card' for no key update`;
    if (!of) return;
    const tooLate = !open(l), low = of.kind === "bid" && of.price_cents < minBid(l);
    if (tooLate || low) {
      await tx`update offers set status = 'lost' where id = ${of.id}`;
      await tell(tx, of.buyer_id, tooLate ? `Too late: ${l.title}` : `Outbid already: ${l.title}`, tooLate ? "It ended before your card was saved. You weren't charged." : `Someone bid more while you were adding your card. The next bid is ${money(minBid(l))}.`, `/item/${l.id}`);
      return;
    }
    await tx`update offers set status = 'waiting', payment_method_id = ${paymentMethod}, ranked_at = clock_timestamp(), expires_at = ${of.kind === "offer" ? plus(C.OFFER_HOURS * HOUR) : null} where id = ${of.id}`;
    if (of.kind === "bid") await rankBids(tx, l, of.buyer_id);
    else await tell(tx, l.seller_id, `Offer: ${money(of.price_cents)} for ${l.title}`, `Accept, counter or decline within ${C.OFFER_HOURS} hours. Their card is ready to be charged.`, "/sell");
  });
}
/** Raising your maximum is private: it only moves the price if someone else is bidding. */
export async function raiseBid(buyerId: string, listingId: string, cents: number) {
  await sql.begin(async (tx) => {
    const l = await lockListing(tx, listingId);
    if (!open(l) || l.format !== "auction") throw new Oops("This auction has ended.");
    const [of] = await tx<Offer[]>`select * from offers where listing_id = ${l.id} and buyer_id = ${buyerId} and status = 'waiting' for no key update`;
    if (!of) throw new Oops("Place a bid first.");
    const least = Math.max(minBid(l), of.price_cents + 100);
    if (!Number.isInteger(cents) || cents < least || cents > C.MAX_PRICE) throw new Oops(`Enter ${money(least)} or more.`);
    const max = draftOrder(l, await profile(tx, l.seller_id), cents, 1, of.fulfilment, of.address, of.shipping_cents).total_cents;
    await tx`update offers set price_cents = ${cents}, max_total_cents = ${max}, ranked_at = clock_timestamp() where id = ${of.id}`;
    await rankBids(tx, l, buyerId);
  });
}
const ranked = (tx: Tx, id: string) => tx<Offer[]>`select * from offers where listing_id = ${id} and kind = 'bid' and status = 'waiting' order by price_cents desc, ranked_at, id`;
async function rankBids(tx: Tx, l: Listing, by: string) {
  const all = await ranked(tx, l.id), price = Math.max(l.bids ? l.price_cents : 0, bidPrice(l.start_cents!, all.map((b) => b.price_cents)));
  await tx`update listings set price_cents = ${price}, bids = bids + 1 where id = ${l.id}`;
  const lead = all[0], next = all[1];
  if (lead.buyer_id !== by) await tell(tx, by, `You've been outbid: ${l.title}`, `Someone has a higher maximum. It's at ${money(price)} now.`, `/item/${l.id}`);
  else if (next && next.price_cents >= (l.bids ? l.price_cents : 0)) await tell(tx, next.buyer_id, `You've been outbid: ${l.title}`, `It's at ${money(price)} now. Raise your maximum to stay in.`, `/item/${l.id}`);
}
export async function dropOffer(buyerId: string, offerId: string) {
  const r = await sql`update offers set status = 'cancelled' where id = ${offerId} and buyer_id = ${buyerId} and kind = 'offer' and status in ('needs_card','waiting','countered')`;
  if (!r.count) throw new Oops("This can't be taken back. Bids are final, and accepted offers are already sales.");
}

async function orderFromOffer(tx: Tx, l: Listing, of: Offer, unit: number) {
  const seller = await profile(tx, l.seller_id);
  const d = draftOrder(l, seller, unit, 1, of.fulfilment, of.address, of.shipping_cents);
  if (d.total_cents > of.max_total_cents) {                        // never charge more than was agreed
    await tx`update offers set status = 'lost' where id = ${of.id}`;
    await tell(tx, of.buyer_id, `Please try again: ${l.title}`, "The taxes on this item changed, so we didn't use your card.", `/item/${l.id}`);
    return null;
  }
  await tx`update offers set status = 'won' where id = ${of.id}`;
  return insertOrder(tx, l, of.buyer_id, d, { quantity: 1, fulfilment: of.fulfilment, address: of.address, service: of.shipping_service, offerId: of.id, holdMs: C.FAILED_CARD_HOURS * HOUR });
}
/** Seller answers an offer, or the buyer answers a counter-offer. A yes from either side is a sale. */
export async function answerOffer(who: string, offerId: string, say: "accept" | "decline" | "counter", cents = 0) {
  const o = await sql.begin(async (tx) => {
    const [ref] = await tx<Offer[]>`select * from offers where id = ${offerId}`;
    if (!ref) throw new Oops("That offer is no longer open.");
    const l = await lockListing(tx, ref.listing_id);
    const [of] = await tx<Offer[]>`select * from offers where id = ${offerId} and kind = 'offer' for no key update`;
    const seller = who === l.seller_id, buyer = who === of?.buyer_id;
    if (!of || !(seller || buyer)) throw new Oops("This offer isn't yours to answer.");
    if (of.status !== (seller ? "waiting" : "countered") || of.expires_at! <= now()) throw new Oops("That offer is no longer open.");
    const other = seller ? of.buyer_id : l.seller_id;
    if (say === "decline") {
      await tx`update offers set status = 'declined' where id = ${of.id}`;
      await tell(tx, other, `Declined: ${l.title}`, seller ? "The seller said no to your offer. You can make another, or buy it now." : "The buyer said no to your counter-offer.", seller ? `/item/${l.id}` : "/sell");
      return null;
    }
    const s = await profile(tx, l.seller_id);
    usableSeller(s);
    if (!open(l) || l.stock < 1) throw new Oops("There's none left to sell right now.");
    if (say === "counter") {
      if (!seller) throw new Oops("Accept or decline, or make a new offer.");
      if (!Number.isInteger(cents) || cents <= of.price_cents || cents >= l.price_cents) throw new Oops(`Counter with more than ${money(of.price_cents)} and less than ${money(l.price_cents)}.`);
      await tx`update offers set status = 'countered', counter_cents = ${cents}, expires_at = ${plus(C.OFFER_HOURS * HOUR)} where id = ${of.id}`;
      await tell(tx, of.buyer_id, `Counter-offer: ${money(cents)} for ${l.title}`, `Accept or decline within ${C.OFFER_HOURS} hours.`, `/item/${l.id}`);
      return null;
    }
    const unit = seller ? of.price_cents : of.counter_cents!;
    // Saying yes to a counter is agreeing to its new total, which the page shows beside the button.
    if (buyer) of.max_total_cents = draftOrder(l, s, unit, 1, of.fulfilment, of.address, of.shipping_cents).total_cents;
    return orderFromOffer(tx, l, of, unit);
  });
  if (say !== "accept") return null;
  if (!o) throw new Oops("The taxes on this item changed, so the buyer has to offer again.");
  await chargeOffer(o.id);
  return o.id;
}
/** The auction clock ran out: the highest maximum wins, at the current price. */
async function endAuction(id: string) {
  const o = await sql.begin(async (tx) => {
    const l = await lockListing(tx, id);
    if (l.status !== "active" || l.format !== "auction" || l.ends_at! > now()) return null;
    const s = await profile(tx, l.seller_id);
    for (const top of s.suspended_at || !s.payouts_ready ? [] : await ranked(tx, l.id)) {
      const o = await orderFromOffer(tx, l, top, Math.min(top.price_cents, l.price_cents));
      if (!o) continue;
      await tx`update listings set status = 'sold' where id = ${l.id}`;
      await closeOffers(tx, l, `won by another bidder at ${money(l.price_cents)}`);
      return o;
    }
    await tx`update listings set status = 'ended' where id = ${l.id}`;
    await closeOffers(tx, l, "ended");
    await tell(tx, l.seller_id, `No bids: ${l.title}`, "List it again with a lower opening bid, or at a fixed price.", "/sell");
    return null;
  });
  if (o) await chargeOffer(o.id);
}
/** Cutting a price tells everyone watching. That is the point of watching. */
export async function changePrice(sellerId: string, listingId: string, cents: number) {
  await sql.begin(async (tx) => {
    const l = await lockListing(tx, listingId);
    if (l.seller_id !== sellerId || l.status !== "active" || l.format !== "fixed") throw new Oops("This price can't be changed.");
    if (!(cents >= C.MIN_PRICE && cents <= C.MAX_PRICE)) throw new Oops(`The price can be ${money(C.MIN_PRICE)} to ${money(C.MAX_PRICE)}.`);
    await tx`update listings set price_cents = ${cents} where id = ${l.id}`;
    if (cents < l.price_cents) for (const w of await tx<{ profile_id: string }[]>`select profile_id from watches where listing_id = ${l.id}`) await tell(tx, w.profile_id, `Price cut: ${l.title}`, `Now ${money(cents)}, was ${money(l.price_cents)}.`, `/item/${l.id}`);
  });
}
export async function chargeOffer(orderId: string): Promise<boolean> {
  const [o] = await sql<Order[]>`select * from orders where id = ${orderId} and status = 'pending_payment'`;
  if (!o?.offer_id) return false;
  const [of] = await sql<Offer[]>`select * from offers where id = ${o.offer_id}`;
  let r;
  try { r = await pay().chargeSaved(o, of, await profile(sql, o.buyer_id)); }
  catch (e) { console.error("charge will be retried", o.id, e); return false; }
  await sql`update orders set charge_attempted_at = ${now()} where id = ${o.id}`;
  if (r.ok) { await markPaid(o.id, r.paymentRef, r.chargeRef); return true; }
  // Card refused, or the bank wants the buyer present: hold it for them for two hours.
  await openCheckout(o).catch((e) => console.error("checkout after decline", o.id, e));
  await tell(sql, o.buyer_id, `Your card didn't go through: ${o.item.title}`, `It's yours. We're holding it for ${C.FAILED_CARD_HOURS} hours so you can pay another way.`, link(o));
  return false;
}

// ───────────────────────── Refund and complete: every order ends in one of these two

async function refundAll(tx: Tx, l: Listing, o: Order, reason: string, x: { cents?: number; restock?: boolean; endListing?: boolean } = {}) {
  const cents = x.cents ?? o.total_cents;
  await tx`update orders set status = 'refunded', cancel_reason = ${reason}, completed_at = ${now()} where id = ${o.id}`;
  await job(tx, o, "refund", reason, cents);
  if (o.label_ref && !o.shipped_at && o.label_ref !== "buying") await job(tx, o, "void_label", "unused", 0);
  if (x.restock) await tx`update listings set stock = stock + ${o.quantity}, status = case when status = 'sold' then (case when format = 'fixed' then 'active' else 'ended' end) else status end where id = ${l.id}`;
  if (x.endListing) { await tx`update listings set status = 'ended' where id = ${l.id} and status in ('active','sold')`; await closeOffers(tx, l, "taken down"); }
  await tell(tx, o.buyer_id, `Refund on its way: ${money(cents)}`, `For "${o.item.title}". Cards usually show it within 5 to 10 days.`, link(o));
}
async function complete(tx: Tx, o: Order, partial = 0) {
  await tx`update orders set status = 'completed', completed_at = ${now()}, fee_cents = ${feeOn(Math.max(0, o.item_cents - partial))} where id = ${o.id}`;
  if (partial) await job(tx, o, "refund", "partial", partial);
  await payOut(tx, o, "sale", Math.max(0, o.item_cents + o.gst_cents - partial - feeOn(Math.max(0, o.item_cents - partial))));
}
/** What the seller is due, less anything they already owe us. */
async function payOut(tx: Tx, o: Order, reason: string, due: number) {
  const [p] = await tx<Profile[]>`select * from profiles where id = ${o.seller_id} for no key update`;
  const kept = Math.min(p.balance_owed_cents, due);
  if (kept) {
    await tx`update profiles set balance_owed_cents = balance_owed_cents - ${kept} where id = ${p.id}`;
    await book(tx, "seller_repaid", -kept, o.id, p.id, "kept from a sale");
  }
  await job(tx, o, "payout", reason, due - kept);
  if (due) await tell(tx, p.id, `You've been paid ${money(due - kept)}`, kept ? `For "${o.item.title}", after ${money(kept)} you owed.` : `For "${o.item.title}". It reaches your bank in a few business days.`, link(o));
}

// ───────────────────────── Before it ships or is picked up

function mine(o: Order, who: string, role: "buyer_id" | "seller_id") { if (o[role] !== who) throw new Oops("This isn't your order."); }

export async function buyerCancels(buyerId: string, orderId: string) {
  await sql.begin(async (tx) => {
    const { l, o } = await lockOrder(tx, orderId);
    mine(o, buyerId, "buyer_id");
    if (l.format === "auction") throw new Oops("A winning bid can't be cancelled. Message the seller, who can still cancel it.");
    if (o.status !== "paid" || o.label_ref) throw new Oops("It's too late to cancel. If something's wrong when it arrives, you can report a problem.");
    if (o.fulfilment === "ship" && o.paid_at! < plus(-C.BUYER_CANCEL_MINUTES * MIN)) throw new Oops("You can cancel within an hour of paying. Message the seller, who can still cancel it.");
    if (o.fulfilment === "pickup" && o.no_shows > 0) throw new Oops("Please set a new pickup time. You've already missed one.");
    await refundAll(tx, l, o, "buyer_cancelled", { restock: true });
    await tell(tx, o.seller_id, `Cancelled: ${o.item.title}`, "The buyer changed their mind. It's back on sale.", link(o));
  });
}
export async function sellerCancels(sellerId: string, orderId: string, buyerAsked: boolean) {
  await sql.begin(async (tx) => {
    const { l, o } = await lockOrder(tx, orderId);
    mine(o, sellerId, "seller_id");
    if (o.status !== "paid") throw new Oops("This order can't be cancelled any more.");
    // "The buyer asked" only counts if the buyer wrote something; otherwise it's a failed sale.
    const [{ n }] = await tx<{ n: number }[]>`select count(*)::int n from messages where order_id = ${o.id} and sender_id = ${o.buyer_id}`;
    const fair = buyerAsked && n > 0;
    await refundAll(tx, l, o, fair ? "buyer_asked" : "seller_cancelled", fair ? { restock: true } : { endListing: true });
    if (!fair) await strike(tx, o, "Seller cancelled");
  });
}
export async function printLabel(sellerId: string, orderId: string) {
  const o = await sql.begin(async (tx) => {
    const { o } = await lockOrder(tx, orderId);
    mine(o, sellerId, "seller_id");
    if (o.status !== "paid" || o.fulfilment !== "ship") throw new Oops("This order doesn't need a label.");
    if (o.chargeback_status) throw new Oops("Please don't ship this: the buyer's bank is questioning the payment.");
    if (o.label_url) return null;
    if (o.label_ref && o.label_started_at! > plus(-10 * MIN)) throw new Oops("The label is on its way. Refresh in a moment.");
    await tx`update orders set label_ref = 'buying', label_started_at = ${now()} where id = ${o.id}`;
    return o;
  });
  if (!o) return;
  try {
    const seller = await profile(sql, sellerId);
    const lb = await ship.buyLabel(sellerAddress(seller), o.address!, parcel(o.item, o.quantity), o.item_cents, o.shipping_service);
    await sql`update orders set label_ref = ${lb.ref}, label_url = ${lb.url}, label_cents = ${lb.cents}, carrier = ${lb.carrier}, tracking_number = ${lb.tracking}, tracking_url = ${lb.trackingUrl} where id = ${o.id}`;
  } catch (e) { await sql`update orders set label_ref = null where id = ${o.id} and label_ref = 'buying'`; throw e; }
}
/** Several of the same thing go in one box, stacked on the shortest side. */
export function parcel(i: Pick<Item, "weight_g" | "length_cm" | "width_cm" | "height_cm">, qty: number): ship.Parcel {
  const [a, b, c] = [i.length_cm!, i.width_cm!, i.height_cm!].sort((x, y) => y - x);
  const p = { weight_g: i.weight_g! * qty, length_cm: a, width_cm: b, height_cm: c * qty };
  if (p.weight_g > C.MAX_SHIP_GRAMS || p.height_cm > 150) throw new Oops("That many won't fit in one parcel. Try a smaller quantity.");
  return p;
}

// ───────────────────────── Pickup

export async function setPickup(who: string, orderId: string, at: Date) {
  await sql.begin(async (tx) => {
    const { o } = await lockOrder(tx, orderId);
    if (who !== o.buyer_id && who !== o.seller_id) throw new Oops("This isn't your order.");
    if (o.status !== "paid" || o.fulfilment !== "pickup") throw new Oops("This order isn't waiting for pickup.");
    if (o.pickup_at && o.pickup_at < now()) throw new Oops("That time has passed. Say what happened first.");
    if (!(at > now()) || at > plus(14 * DAY)) throw new Oops("Choose a time in the next two weeks.");
    await tx`update orders set pickup_at = ${at}, act_by = greatest(act_by, ${endOfDay(plus(2 * DAY, at))}) where id = ${o.id}`;
    await tell(tx, who === o.buyer_id ? o.seller_id : o.buyer_id, `Pickup set for ${dayTime(at)}`, `"${o.item.title}". If that doesn't work, change it on the order page.`, link(o));
  });
}
export async function newCode(buyerId: string, orderId: string) {
  const r = await sql`update orders set pickup_code = ${String(randomInt(0, 1_000_000)).padStart(6, "0")}, pickup_attempts = 0 where id = ${orderId} and buyer_id = ${buyerId} and status = 'paid' and fulfilment = 'pickup'`;
  if (!r.count) throw new Oops("This order isn't waiting for pickup.");
}
export async function handOver(sellerId: string, orderId: string, code: string) {
  const err = await sql.begin(async (tx) => {
    const { o } = await lockOrder(tx, orderId);
    mine(o, sellerId, "seller_id");
    if (o.status !== "paid" || o.fulfilment !== "pickup") throw new Oops("This order isn't waiting for pickup.");
    if (o.chargeback_status) throw new Oops("Please don't hand this over: the buyer's bank is questioning the payment.");
    if (o.pickup_attempts >= 5) return "Too many wrong codes. Ask the buyer to tap “Get a new code”.";
    if (code.replace(/\D/g, "") !== o.pickup_code) { await tx`update orders set pickup_attempts = pickup_attempts + 1 where id = ${o.id}`; return "That code doesn't match. Check it with the buyer."; }
    await tx`update orders set delivered_at = ${now()} where id = ${o.id}`;
    await complete(tx, o);
    await tell(tx, o.buyer_id, `Picked up: ${o.item.title}`, "Enjoy it. Tell others how it went.", link(o));
    return null;
  });
  if (err) throw new Oops(err);                                    // thrown outside, so the attempt is still counted
}
export async function noShow(who: string, orderId: string) {
  await sql.begin(async (tx) => {
    const { l, o } = await lockOrder(tx, orderId);
    if (who !== o.buyer_id && who !== o.seller_id) throw new Oops("This isn't your order.");
    if (o.status !== "paid" || !o.pickup_at) throw new Oops("There's no pickup time set.");
    if (o.pickup_at > plus(-30 * MIN)) throw new Oops("Please give them 30 minutes past the agreed time.");
    if (who === o.buyer_id) {
      await refundAll(tx, l, o, "seller_no_show", { endListing: true });
      await strike(tx, o, "Seller missed a pickup");
      await tell(tx, o.seller_id, `Cancelled: ${o.item.title}`, "The buyer says you weren't there. If that's wrong, reply to this email.", link(o));
    } else if (!o.no_shows) {
      await tx`update orders set no_shows = 1, pickup_at = null, act_by = ${endOfDay(plus(7 * DAY))} where id = ${o.id}`;
      await tell(tx, o.buyer_id, `You missed a pickup: ${o.item.title}`, "Please set a new time. If you miss it again the order is cancelled and a small fee is kept.", link(o));
    } else {
      const fee = noShowFee(o);
      await refundAll(tx, l, o, "buyer_no_show", { cents: o.total_cents - fee, restock: true });
      await payOut(tx, o, "no_show_fee", fee);
    }
  });
}
export const noShowFee = (o: Pick<Order, "item_cents">) => Math.min(C.NO_SHOW_MAX, Math.round(o.item_cents * C.NO_SHOW_RATE));

// ───────────────────────── In the mail

/** Tracking news for an order or for a return. */
export async function tracked(number: string, s: ship.Track) {
  if (s === "waiting") return;
  const [r] = await sql<{ id: string; back: boolean }[]>`select id, false back from orders where tracking_number = ${number} union all select order_id, true from problems where return_tracking = ${number} limit 1`;
  if (!r) return;
  await sql.begin(async (tx) => {
    const { o } = await lockOrder(tx, r.id);
    if (r.back) {
      const [p] = await tx<Problem[]>`select * from problems where order_id = ${o.id} for no key update`;
      if (s === "moving" && p.status === "return_approved") {
        await tx`update problems set status = 'return_shipped', respond_by = ${plus(21 * DAY)} where id = ${p.id}`;
        await tell(tx, o.seller_id, `Return on its way: ${o.item.title}`, "We'll tell you when it arrives.", link(o));
      } else if (s === "delivered" && ["return_approved", "return_shipped"].includes(p.status)) {
        await tx`update problems set status = 'return_received', respond_by = ${endOfDay(plus(C.RETURN_CHECK_DAYS * DAY))} where id = ${p.id}`;
        await tell(tx, o.seller_id, `Return delivered: ${o.item.title}`, `Check it within ${C.RETURN_CHECK_DAYS} days. After that the buyer is refunded automatically.`, link(o));
      } else if (s === "failed" && ["return_approved", "return_shipped"].includes(p.status)) await toUs(tx, p, o, "The carrier couldn't deliver the return.");
      return;
    }
    if (o.status !== "paid" && o.status !== "shipped") return;
    if (s === "moving" && o.status === "paid") {
      await tx`update orders set status = 'shipped', shipped_at = ${now()} where id = ${o.id}`;
      await tell(tx, o.buyer_id, `Shipped: ${o.item.title}`, "It's with the carrier. Follow it from your order page.", link(o));
    } else if (s === "delivered") {
      const by = endOfDay(plus(C.INSPECT_DAYS * DAY));
      await tx`update orders set status = 'delivered', shipped_at = coalesce(shipped_at, ${now()}), delivered_at = ${now()}, inspect_by = ${by} where id = ${o.id}`;
      await tell(tx, o.buyer_id, `Delivered: ${o.item.title}`, `Check it over. If something's wrong, tell us by ${day(by)}. After that the seller is paid.`, link(o));
    } else if (s === "failed") {
      await tx`update orders set status = 'problem', shipped_at = coalesce(shipped_at, ${now()}) where id = ${o.id}`;
      await tx`insert into problems (order_id, reason, details, status, created_at) values (${o.id}, 'not_arrived', 'The carrier reported that it could not deliver this parcel.', 'with_us', ${now()}) on conflict do nothing`;
      await tell(tx, o.buyer_id, `Delivery problem: ${o.item.title}`, "The carrier couldn't deliver it. Your money is safe and we're looking into it.", link(o));
      await tell(tx, o.seller_id, `Delivery problem: ${o.item.title}`, "The carrier couldn't deliver it. We're looking into it.", link(o));
      await tellAdmins(tx, `Delivery failed on order ${o.number}`, link(o));
    }
  });
}
async function tellAdmins(tx: Tx, title: string, href: string) {
  for (const a of await tx<{ id: string }[]>`select id from profiles where is_admin`) await tell(tx, a.id, title, "Needs a decision.", href);
}

/** Buyer is happy and doesn't want to make the seller wait. */
export async function allGood(buyerId: string, orderId: string) {
  await sql.begin(async (tx) => { const { o } = await lockOrder(tx, orderId); mine(o, buyerId, "buyer_id"); if (o.status !== "delivered") throw new Oops("This order isn't waiting on you."); await complete(tx, o); });
}

// ───────────────────────── When something is wrong

export async function reportProblem(buyerId: string, orderId: string, x: { reason: string; details: string; photos: string[] }) {
  const auto = await sql.begin(async (tx) => {
    const { o } = await lockOrder(tx, orderId);
    mine(o, buyerId, "buyer_id");
    if (!C.REASONS[x.reason]) throw new Oops("Choose what went wrong.");
    if (x.details.trim().length < 10) throw new Oops("Tell us a little more about what's wrong.");
    if (o.status === "shipped") {
      if (x.reason !== "not_arrived") throw new Oops("You can report this once it's delivered.");
      if (o.shipped_at! > plus(-C.NOT_ARRIVED_AFTER_DAYS * DAY)) throw new Oops(`It may still be on its way. If it isn't there ${C.NOT_ARRIVED_AFTER_DAYS} days after shipping, report it here.`);
    } else if (o.status !== "delivered" || o.inspect_by! < now()) throw new Oops("The time to report a problem with this order has passed.");
    if (x.reason === "changed_mind" && !o.item.returns_ok) throw new Oops("This seller doesn't take returns for a change of mind.");
    if (["damaged", "not_as_described", "wrong_item"].includes(x.reason) && !x.photos.length) throw new Oops("Add at least one photo so the seller can see the problem.");
    const us = x.reason === "not_arrived", auto = x.reason === "changed_mind";
    const by = endOfDay(plus(C.SELLER_REPLY_DAYS * DAY));
    await tx`update orders set status = 'problem' where id = ${o.id}`;
    // A cleared "delivery failed" record may already exist; one order has one problem record.
    const [p] = await tx<Problem[]>`insert into problems (order_id, reason, details, photos, status, respond_by, created_at) values (${o.id}, ${x.reason}, ${x.details}, ${x.photos}, ${us ? "with_us" : "waiting_seller"}, ${us ? null : by}, ${now()})
      on conflict (order_id) do nothing returning *`;
    if (!p) throw new Oops("We've already looked at a problem on this order. Reply to any of our emails to reach us.");
    await tell(tx, o.seller_id, `Problem reported: ${o.item.title}`, us ? "The buyer says it never arrived. We're checking with the carrier." : `${C.REASONS[x.reason]}. Please answer by ${day(by)}, or a return is approved automatically.`, link(o));
    if (us) await tellAdmins(tx, `Not arrived: order ${o.number}`, link(o));
    return auto ? p.id : null;
  });
  if (auto) await approveReturn(auto);
}
async function lockProblem(tx: Tx, id: string) {
  const [r] = await tx<{ order_id: string }[]>`select order_id from problems where id = ${id}`;
  if (!r) throw new Oops("That report doesn't exist.");
  const { l, o } = await lockOrder(tx, r.order_id);
  const [p] = await tx<Problem[]>`select * from problems where id = ${id} for no key update`;
  return { l, o, p };
}
const atFault = (p: Problem) => ["damaged", "not_as_described", "wrong_item"].includes(p.reason);
async function shut(tx: Tx, p: Problem, outcome: string) { await tx`update problems set status = 'closed', outcome = ${outcome}, closed_at = ${now()}, respond_by = null where id = ${p.id}`; }
async function toUs(tx: Tx, p: Problem, o: Order, why: string) {
  await tx`update problems set status = 'with_us', respond_by = null where id = ${p.id}`;
  for (const id of [o.buyer_id, o.seller_id]) await tell(tx, id, `We're deciding: ${o.item.title}`, `${why} We'll look at what you've both sent and decide within 2 business days.`, link(o));
  await tellAdmins(tx, `Decision needed on order ${o.number}`, link(o));
}

export async function sellerAnswers(sellerId: string, problemId: string, x: { action: "refund" | "return" | "partial" | "disagree"; reply: string; cents?: number; photos: string[] }) {
  await sql.begin(async (tx) => {
    const { l, o, p } = await lockProblem(tx, problemId);
    mine(o, sellerId, "seller_id");
    const checking = p.status === "return_received";
    if (p.status !== "waiting_seller" && !(checking && ["refund", "disagree"].includes(x.action))) throw new Oops("This report isn't waiting for you.");
    await tx`update problems set seller_reply = ${x.reply || p.seller_reply}, seller_photos = ${x.photos.length ? x.photos : p.seller_photos} where id = ${p.id}`;
    if (x.action === "refund") { if (checking) await refundReturn(tx, l, o, p); else { await refundAll(tx, l, o, "seller_refunded"); await shut(tx, p, "Refunded in full. The buyer keeps the item."); } }
    if (x.action === "partial") {
      if (!x.cents || !(x.cents >= 100) || x.cents > Math.floor(o.item_cents * 0.9)) throw new Oops(`Offer between ${money(100)} and ${money(Math.floor(o.item_cents * 0.9))}.`);
      await tx`update problems set status = 'partial_offered', partial_cents = ${x.cents}, respond_by = ${endOfDay(plus(3 * DAY))} where id = ${p.id}`;
      await tell(tx, o.buyer_id, `The seller offers ${money(x.cents)} back`, `Keep "${o.item.title}" and get part of your money back. Accept or decline within 3 days.`, link(o));
    }
    if (x.action === "disagree") { if (x.reply.trim().length < 10) throw new Oops("Tell us why you disagree."); await toUs(tx, p, o, "You don't agree on what happened."); }
  });
  if (x.action === "return") await approveReturn(problemId);
}
export async function buyerAnswersPartial(buyerId: string, problemId: string, yes: boolean) {
  await sql.begin(async (tx) => {
    const { o, p } = await lockProblem(tx, problemId);
    mine(o, buyerId, "buyer_id");
    if (p.status !== "partial_offered") throw new Oops("There's no offer to answer.");
    if (!yes) return toUs(tx, p, o, "The partial refund was declined.");
    await complete(tx, o, p.partial_cents!);
    await shut(tx, p, `Settled with ${money(p.partial_cents!)} back.`);
  });
}
/** Buys the return label. If that can't be done, a person takes over. */
export async function approveReturn(problemId: string) {
  const [r] = await sql<(Problem & { o: string })[]>`select *, order_id o from problems where id = ${problemId}`;
  const [o] = await sql<Order[]>`select * from orders where id = ${r.o}`;
  if (!["waiting_seller", "with_us"].includes(r.status) || r.return_label_ref) return;
  const claimed = await sql`update problems set return_label_ref = 'buying' where id = ${problemId} and return_label_ref is null and status = ${r.status}`;
  if (!claimed.count) return;
  let lb: ship.Label | null = null;
  try { lb = await ship.buyLabel(o.address!, sellerAddress(await profile(sql, o.seller_id)), parcel(o.item, o.quantity), o.item_cents, null); }
  catch (e) { console.error("return label", o.id, e); }
  await sql.begin(async (tx) => {
    const { o, p } = await lockProblem(tx, problemId);
    if (!lb) { await tx`update problems set return_label_ref = null where id = ${p.id}`; await toUs(tx, p, o, "We couldn't make a return label automatically."); return; }
    await tx`update problems set status = 'return_approved', return_label_url = ${lb.url}, return_label_ref = ${lb.ref}, return_label_cents = ${lb.cents}, return_carrier = ${lb.carrier}, return_tracking = ${lb.tracking}, respond_by = ${endOfDay(plus(C.RETURN_SHIP_DAYS * DAY))} where id = ${p.id}`;
    await tell(tx, o.buyer_id, `Send it back: ${o.item.title}`, `Print the label and drop it off within ${C.RETURN_SHIP_DAYS} days. You're refunded once it's back.`, link(o));
    if (p.reason !== "changed_mind") await tell(tx, o.seller_id, `Return approved: ${o.item.title}`, "The buyer has a label to send it back.", link(o));
  });
}
async function refundReturn(tx: Tx, l: Listing, o: Order, p: Problem) {
  if (atFault(p)) {
    await refundAll(tx, l, o, "returned");
    await owe(tx, o, (o.label_cents ?? 0) + (p.return_label_cents ?? 0), "shipping both ways on a return");
    await shut(tx, p, "Returned and refunded in full.");
  } else await refundAll(tx, l, o, "returned", { cents: changedMindRefund(o, p.return_label_cents ?? 0) }), await shut(tx, p, "Returned. Refunded less shipping.");
}
/** Changed mind: everything back except shipping there (with its tax) and shipping back. */
export function changedMindRefund(o: Pick<Order, "total_cents" | "item_cents" | "shipping_cents" | "gst_cents" | "pst_cents">, returnLabel: number) {
  const shipTax = Math.round((o.shipping_cents / (o.item_cents + o.shipping_cents)) * (o.gst_cents + o.pst_cents));
  return Math.max(0, o.total_cents - o.shipping_cents - shipTax - returnLabel);
}

export type Ruling = "refund" | "refund_and_pay_seller" | "pay_seller" | "partial" | "return";
export async function rule(adminId: string, problemId: string, ruling: Ruling, cents = 0) {
  if (!(await profile(sql, adminId))?.is_admin) throw new Oops("Only staff can do that.");
  if (ruling === "return") { const [p] = await sql<Problem[]>`select * from problems where id = ${problemId}`; if (p?.status !== "with_us") throw new Oops("Already decided."); return approveReturn(problemId); }
  await sql.begin(async (tx) => {
    const { l, o, p } = await lockProblem(tx, problemId);
    if (p.status !== "with_us") throw new Oops("Already decided.");
    if (ruling === "refund") { await refundAll(tx, l, o, "ruled_refund"); await shut(tx, p, "We refunded the buyer in full."); }
    if (ruling === "refund_and_pay_seller") {                      // lost by the carrier: neither person did anything wrong
      await refundAll(tx, l, o, "lost_by_carrier");
      await payOut(tx, o, "lost_by_carrier", o.item_cents + o.gst_cents - o.fee_cents);
      await shut(tx, p, "Lost by the carrier. Buyer refunded, seller paid.");
    }
    if (ruling === "pay_seller") { await complete(tx, o); await shut(tx, p, "We found the item was as described. Seller paid."); }
    if (ruling === "partial") {
      if (!(cents >= 100) || cents > Math.floor(o.item_cents * 0.9)) throw new Oops("Choose an amount up to 90% of the item price.");
      await complete(tx, o, cents); await shut(tx, p, `We settled it with ${money(cents)} back to the buyer.`);
    }
    const [q] = await tx<Problem[]>`select outcome from problems where id = ${p.id}`;
    for (const id of [o.buyer_id, o.seller_id]) await tell(tx, id, `Decided: ${o.item.title}`, q.outcome ?? "", link(o));
  });
}

// ───────────────────────── Chargebacks (the buyer went to their bank)

export async function chargeback(paymentRef: string, ref: string, state: "open" | "won" | "lost") {
  const [f] = await sql<{ id: string }[]>`select id from orders where payment_ref = ${paymentRef}`;
  if (!f) return;
  const o = await sql.begin(async (tx) => {
    const { o } = await lockOrder(tx, f.id);
    if (o.chargeback_status === state || (o.chargeback_status && state === "open")) return null;
    await tx`update orders set chargeback_ref = ${ref}, chargeback_status = ${state} where id = ${o.id}`;
    if (state !== "won" && o.seller_paid_cents > 0) await job(tx, o, "clawback", "chargeback", o.seller_paid_cents);
    if (state === "won") {
      const [cb] = await tx<Job[]>`select * from money_jobs where order_id = ${o.id} and kind = 'clawback' and reason = 'chargeback'`;
      if (cb) await payOut(tx, o, "chargeback_won", cb.amount_cents);
      await tell(tx, o.seller_id, `The bank sided with you: ${o.item.title}`, "The money is yours.", link(o));
    }
    if (state === "open") {
      await tell(tx, o.seller_id, `Payment questioned: ${o.item.title}`, "The buyer's bank opened a dispute, so this money is on hold. If you haven't shipped, please don't. We're sending the bank our records.", link(o));
      await tellAdmins(tx, `Bank dispute on order ${o.number}`, link(o));
    }
    if (state === "lost") await tell(tx, o.seller_id, `The bank sided with the buyer: ${o.item.title}`, "The payment was returned to the buyer. It comes out of this sale or your next ones.", link(o));
    return o;
  });
  if (o && state === "open") await pay().evidence(ref, await evidence(o)).catch((e) => console.error("evidence", o.id, e));
}
async function evidence(o: Order) {
  const ms = await sql<{ body: string; created_at: Date; sender_id: string }[]>`select * from messages where order_id = ${o.id} order by created_at limit 50`;
  return [
    `Order ${o.number}: ${o.item.title}. Paid ${o.paid_at?.toISOString()} for ${money(o.total_cents)}.`, `Description shown at purchase: ${o.item.description}`,
    o.fulfilment === "pickup" ? (o.delivered_at ? `Collected in person ${o.delivered_at.toISOString()}, confirmed with a one-time code known only to the buyer.` : "Not yet collected.")
      : `Carrier ${o.carrier ?? "n/a"}, tracking ${o.tracking_number ?? "n/a"}. Shipped ${o.shipped_at?.toISOString() ?? "no"}. Delivered ${o.delivered_at?.toISOString() ?? "no"} to ${o.address?.city}, ${o.address?.province}.`,
    `The buyer had ${C.INSPECT_DAYS} days after delivery to report a problem and get a refund.`,
    ...ms.map((m) => `${m.created_at.toISOString()} ${m.sender_id === o.buyer_id ? "Buyer" : "Seller"}: ${m.body}`),
  ].join("\n");
}

// ───────────────────────── The money queue

export async function runMoney(limit = 20) {
  // Claiming pushes the next try into the future, so two runs never send the same row, and a crash retries it.
  const jobs = await sql<Job[]>`update money_jobs set attempts = attempts + 1, next_try_at = ${now()}::timestamptz + make_interval(mins => least(240, 2 * power(2, attempts))::int)
    where id in (select id from money_jobs where status = 'queued' and next_try_at <= ${now()} order by created_at limit ${limit} for update skip locked) returning *`;
  for (const j of jobs) {
    try { await sendMoney(j); }
    catch (e) {
      const dead = j.attempts >= 10;
      await sql`update money_jobs set last_error = ${String((e as Error).message).slice(0, 500)}, status = ${dead ? "failed" : "queued"} where id = ${j.id}`;
      if (dead) await sql.begin((tx) => tellAdmins(tx, `A ${j.kind} needs attention`, "/admin"));
    }
  }
}
async function sendMoney(j: Job) {
  const [o] = await sql<Order[]>`select * from orders where id = ${j.order_id}`;
  const own = j.payment_ref === o.payment_ref;
  const skip = (why: string) => sql`update money_jobs set status = 'done', done_at = ${now()}, provider_ref = ${why} where id = ${j.id}`;
  if (own && (j.kind === "refund" || j.kind === "payout")) {
    // While the bank is deciding, hold everything. If the buyer won, the bank already gave the money back.
    if (o.chargeback_status === "open") { await sql`update money_jobs set attempts = 0, next_try_at = ${plus(6 * HOUR)} where id = ${j.id}`; return; }
    if (o.chargeback_status === "lost") { await skip("not sent: returned by the bank"); return; }
  }
  let ref: string | null;
  if (j.kind === "refund") ref = await pay().refund(j.payment_ref!, j.amount_cents, j.id);
  else if (j.kind === "void_label") ref = await ship.voidLabel(o.label_ref!);
  else {
    const s = await profile(sql, o.seller_id);
    if (!s.stripe_account_id) throw new Error("seller has no payout account");
    ref = j.kind === "payout" ? await pay().payout(o, s.stripe_account_id, j.amount_cents, j.id, ["sale", "no_show_fee"].includes(j.reason)) : await pay().clawback(o, j.amount_cents, j.id);
  }
  await sql.begin(async (tx) => {
    const r = await tx`update money_jobs set status = 'done', done_at = ${now()}, provider_ref = ${ref ?? "added to what the seller owes"} where id = ${j.id} and status = 'queued'`;
    if (!r.count) return;
    if (j.kind === "refund") { if (own) await tx`update orders set refunded_cents = refunded_cents + ${j.amount_cents} where id = ${o.id}`; await book(tx, "refund", -j.amount_cents, o.id, o.buyer_id, j.reason); }
    if (j.kind === "payout") { await tx`update orders set seller_paid_cents = seller_paid_cents + ${j.amount_cents} where id = ${o.id}`; await book(tx, "payout", -j.amount_cents, o.id, o.seller_id, j.reason); }
    if (j.kind === "clawback") {
      await tx`update orders set seller_paid_cents = greatest(0, seller_paid_cents - ${j.amount_cents}) where id = ${o.id}`;
      if (ref) await book(tx, "clawback", j.amount_cents, o.id, o.seller_id, j.reason); else await owe(tx, o, j.amount_cents, "chargeback");
    }
  });
}

// ───────────────────────── The clock: everything that happens because time passed

const each = async <T>(name: string, rows: T[], f: (r: T) => Promise<unknown>) => { for (const r of rows) try { await f(r); } catch (e) { console.error(`tick ${name}`, r, e); } };

export async function tick() {
  const t = now();
  await each("holds", await sql<{ id: string }[]>`select id from orders where status = 'pending_payment' and hold_expires_at <= ${t} limit 200`, (r) => release(r.id, "hold_expired"));
  await each("charges", await sql<{ id: string }[]>`select id from orders where status = 'pending_payment' and offer_id is not null and charge_attempted_at is null and created_at < ${plus(-MIN)} limit 100`, (r) => chargeOffer(r.id));
  await each("auctions", await sql<{ id: string }[]>`select id from listings where status = 'active' and format = 'auction' and ends_at <= ${t} limit 200`, (r) => endAuction(r.id));
  await each("offers", await sql<(Offer & { title: string; seller_id: string })[]>`update offers f set status = 'expired' from listings l where l.id = f.listing_id and f.kind = 'offer' and f.status in ('waiting','countered') and f.expires_at <= ${t} returning f.*, l.title, l.seller_id`, (f) =>
    tell(sql, f.counter_cents ? f.seller_id : f.buyer_id, `Offer ran out: ${f.title}`, f.counter_cents ? "The buyer didn't answer your counter-offer." : "The seller didn't answer. You weren't charged.", f.counter_cents ? "/sell" : `/item/${f.listing_id}`));
  await each("ending", await sql<Listing[]>`update listings set ending_told_at = ${t} where status = 'active' and format = 'auction' and ending_told_at is null and ends_at < ${plus(DAY)} and ends_at > ${t} returning *`, async (l) => {
    for (const w of await sql<{ profile_id: string }[]>`select profile_id from watches where listing_id = ${l.id}`) await tell(sql, w.profile_id, `Ending soon: ${l.title}`, `At ${money(l.price_cents)}. Ends ${dayTime(l.ends_at!)}.`, `/item/${l.id}`); });
  await each("overdue", await sql<{ id: string }[]>`select id from orders where status = 'paid' and act_by <= ${t} and chargeback_status is null limit 200`, (r) => overdue(r.id));
  await each("done", await sql<{ id: string }[]>`select id from orders where status = 'delivered' and inspect_by <= ${t} limit 200`, (r) => sql.begin(async (tx) => { const { o } = await lockOrder(tx, r.id); if (o.status === "delivered") await complete(tx, o); }));
  await each("problems", await sql<{ id: string }[]>`select id from problems where status not in ('closed','with_us') and respond_by <= ${t} limit 200`, (r) => problemTimeout(r.id));
  await each("reminders", await sql<Order[]>`update orders set reminded_at = ${t} where status = 'paid' and reminded_at is null and act_by < ${plus(DAY)} returning *`, (o) =>
    o.fulfilment === "ship" ? tell(sql, o.seller_id, `Ship today: ${o.item.title}`, `If it isn't with the carrier by ${day(o.act_by!)}, the buyer is refunded.`, link(o))
      : tell(sql, o.buyer_id, `Pick it up soon: ${o.item.title}`, `The order is cancelled after ${day(o.act_by!)}.`, link(o)));
  if (!DEMO) await each("tracking", await sql<{ carrier: string; n: string }[]>`select carrier, tracking_number n from orders where status in ('paid','shipped') and tracking_number is not null
      union all select p.return_carrier, p.return_tracking from problems p where p.status in ('return_approved','return_shipped') order by random() limit 40`, async (r) => tracked(r.n, await ship.track(r.carrier, r.n)));
  await runMoney();
  await sendEmails();
  await sql`delete from actions_log where at < ${plus(-2 * DAY)}`;
}
export async function endListing(id: string, by: string) {
  await sql.begin(async (tx) => {
    const l = await lockListing(tx, id);
    if (l.seller_id !== by) throw new Oops("This isn't your listing.");
    if (l.status !== "active") return;
    if (l.bids) throw new Oops("This auction has bids, so it has to run to the end.");
    await tx`update listings set status = 'ended' where id = ${l.id}`;
    await closeOffers(tx, l, "taken down by the seller");
  });
}
async function overdue(id: string) {
  await sql.begin(async (tx) => {
    const { l, o } = await lockOrder(tx, id);
    if (o.status !== "paid" || o.act_by! > now()) return;
    if (o.fulfilment === "pickup") {
      await refundAll(tx, l, o, "never_picked_up", { restock: true });
      await tell(tx, o.seller_id, `Not picked up: ${o.item.title}`, "The buyer was refunded and it's back on sale.", link(o));
      return;
    }
    // A label means it may be sitting in a mailbox: allow two more business days for the first scan.
    const grace = addBusinessDays(o.act_by!, 2);
    if (o.label_url && grace > now()) return;
    await refundAll(tx, l, o, "not_shipped", { endListing: true });
    await strike(tx, o, "Didn't ship in time");
    await tell(tx, o.seller_id, `Cancelled: ${o.item.title}`, "It wasn't shipped in time, so the buyer was refunded.", link(o));
  });
}
async function problemTimeout(id: string) {
  const [p0] = await sql<Problem[]>`select * from problems where id = ${id}`;
  if (p0.status === "waiting_seller") return approveReturn(id);
  await sql.begin(async (tx) => {
    const { l, o, p } = await lockProblem(tx, id);
    if (!p.respond_by || p.respond_by > now()) return;
    if (p.status === "partial_offered") return toUs(tx, p, o, "The partial refund wasn't answered in time.");
    if (p.status === "return_shipped") return toUs(tx, p, o, "The return hasn't arrived.");
    if (p.status === "return_received") return refundReturn(tx, l, o, p);
    if (p.status === "return_approved") { await complete(tx, o); await shut(tx, p, "The item wasn't sent back in time, so the seller was paid."); await tell(tx, o.buyer_id, `Closed: ${o.item.title}`, "It wasn't sent back in time, so the sale stands.", link(o)); }
  });
}

export async function sendEmails() {
  const key = process.env.RESEND_API_KEY, from = process.env.EMAIL_FROM;
  if (!key || !from) return;
  const rows = await sql<{ id: string; title: string; body: string; href: string; email: string }[]>`update notifications n set email_attempts = email_attempts + 1, emailed_at = now() from profiles p
    where p.id = n.profile_id and n.id in (select id from notifications where emailed_at is null and email_attempts < 5 and created_at > now() - interval '2 days' order by id limit 50 for update skip locked) returning n.id, n.title, n.body, n.href, p.email`;
  for (const r of rows) {
    const res = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(10_000), headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `note-${r.id}` },
      body: JSON.stringify({ from, to: r.email, reply_to: process.env.SUPPORT_EMAIL, subject: r.title, text: `${r.body}\n\n${APP_URL}${r.href}\n\n${C.NAME}` }) }).catch(() => null);
    if (!res?.ok) await sql`update notifications set emailed_at = null where id = ${r.id}`;
  }
}
