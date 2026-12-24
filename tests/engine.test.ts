import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { reset } from "../scripts/db-reset";
import { sql } from "@/lib/server/db";
import * as E from "@/lib/server/engine";
import { DAY, HOUR, MIN, now, resetClock, skipAhead } from "@/lib/server/clock";
import { pay } from "@/lib/server/pay";
import type { Address, Job, Listing, Offer, Order, Problem, Profile } from "@/lib/server/types";

const TO: Address = { name: "B", phone: "5555550100", line1: "1 Quay St", city: "Halifax", province: "NS", postal: "B3J 1A1" };
beforeAll(() => reset(process.env.DATABASE_URL!));
beforeEach(() => { resetClock(); vi.restoreAllMocks(); });
afterAll(() => sql.end());

async function person(x: Partial<Profile> = {}) {
  const [{ id }] = await sql<{ id: string }[]>`insert into auth.users (email) values ('t@example.com') returning id`;
  await sql`insert into profiles ${sql({ id, email: "t@example.com", display_name: "T", line1: "9 Dock Rd", city: "Collingwood", province: "ON", postal_code: "L9Y 3Z2", phone: "5555550101", payouts_ready: true, stripe_account_id: "acct_" + id, ...x } as never)}`;
  return id;
}
async function listing(seller: string, x: Partial<Listing> = {}) {
  const t = now();
  const [l] = await sql<Listing[]>`insert into listings ${sql({ seller_id: seller, status: "active", title: "Chartplotter", category: "electronics", condition: "used", photos: ["/a.jpg"], price_cents: 100000, starts_at: t, weight_g: 2000, length_cm: 30, width_cm: 20, height_cm: 10, ...x } as never)} returning *`;
  return l;
}
const quote = async (l: Listing, b: string, q = 1) => (await sql<{ id: string }[]>`insert into quotes (listing_id, buyer_id, quantity, address, service, cents, created_at) values (${l.id}, ${b}, ${q}, ${sql.json(TO as never)}, 'demo_regular', 2000, ${now()}) returning id`)[0].id;
const order = async (id: string) => (await sql<Order[]>`select * from orders where id = ${id}`)[0];
const L = async (id: string) => (await sql<Listing[]>`select * from listings where id = ${id}`)[0];
const jobs = (id: string) => sql<Job[]>`select * from money_jobs where order_id = ${id} order by created_at`;
const buy = async (l: Listing, b: string, how: "ship" | "pickup" = "ship", quantity = 1) => E.buyNow(b, { listingId: l.id, quantity, fulfilment: how, quoteId: how === "ship" ? await quote(l, b, quantity) : undefined, expected: 99999999 });
const paid = async (l: Listing, b: string, how: "ship" | "pickup" = "ship") => { const { orderId } = await buy(l, b, how); await E.markPaid(orderId, "pi_" + orderId, "ch_" + orderId); return orderId; };
const auction = (s: string, x: Partial<Listing> = {}) => listing(s, { format: "auction", price_cents: 10000, start_cents: 10000, days: 7, ends_at: new Date(now().getTime() + 7 * DAY), offers_ok: false, ...x });
const offer = async (l: Listing, b: string, cents: number, pm = "pm_ok") => { await E.offerOrBid(b, { listingId: l.id, cents, fulfilment: "ship", quoteId: await quote(l, b) }); const [o] = await sql<Offer[]>`select * from offers where listing_id = ${l.id} and buyer_id = ${b} and status = 'needs_card'`; if (!o) return ""; await E.cardSaved(o.id, pm); return o.id; };
const ostat = async (id: string) => (await sql`select status from offers where id = ${id}`)[0].status;
const deliver = async (id: string, s: string) => { await E.printLabel(s, id); const o = await order(id); await E.tracked(o.tracking_number!, "moving"); await E.tracked(o.tracking_number!, "delivered"); };
const problem = async (id: string) => (await sql<Problem[]>`select * from problems where order_id = ${id}`)[0];
const broken = { reason: "damaged", details: "The screen is cracked", photos: ["/p.jpg"] };

test("shipped sale: buyer charged, seller paid only after three days", async () => {
  const s = await person({ gst_number: "123" }), b = await person(), l = await listing(s);
  const id = await paid(l, b);
  let o = await order(id);
  expect([o.item_cents, o.gst_cents, o.total_cents, o.fee_cents]).toEqual([100000, 14280, 116280, 8000]);
  expect((await L(l.id)).status).toBe("sold");
  await deliver(id, s); await E.tick(); expect((await order(id)).status).toBe("delivered");
  skipAhead(4 * DAY + MIN); await E.tick(); await E.tick();
  o = await order(id); expect(o.status).toBe("completed"); expect(o.seller_paid_cents).toBe(100000 + 14280 - 8000);
  expect((await jobs(id)).length).toBe(1);
});
test("fifty people click Buy now on the last one: one gets it", async () => {
  const s = await person(), l = await listing(s), bs = await Promise.all(Array.from({ length: 50 }, () => person()));
  const qs = await Promise.all(bs.map((b) => quote(l, b)));
  const r = await Promise.allSettled(bs.map((b, i) => E.buyNow(b, { listingId: l.id, quantity: 1, fulfilment: "ship", quoteId: qs[i], expected: 100000 })));
  expect(r.filter((x) => x.status === "fulfilled").length).toBe(1); expect((await L(l.id)).stock).toBe(0);
});
test("same buyer clicking many times at once holds only one", async () => {
  const s = await person(), b = await person(), l = await listing(s, { quantity: 3, stock: 3 });
  await Promise.allSettled(Array.from({ length: 8 }, () => buy(l, b)));
  expect((await L(l.id)).stock).toBe(2);
});
test("hold runs out, stock returns; paying late takes it back if it's still there, or refunds", async () => {
  const s = await person(), a = await person(), b = await person(), l = await listing(s);
  const { orderId } = await buy(l, a); skipAhead(32 * MIN); await E.tick();
  expect((await order(orderId)).status).toBe("cancelled"); expect((await L(l.id)).stock).toBe(1);
  const bId = await paid(l, b);
  await E.markPaid(orderId, "pi_late", "ch_late"); await E.markPaid(orderId, "pi_late", "ch_late"); await E.runMoney();
  expect((await order(orderId)).refunded_cents).toBe((await order(orderId)).total_cents); expect((await order(bId)).status).toBe("paid");
  const l2 = await listing(s), x = await buy(l2, a); skipAhead(32 * MIN); await E.tick(); await E.markPaid(x.orderId, "pi_late2", null);
  expect((await order(x.orderId)).status).toBe("paid"); expect((await L(l2.id)).stock).toBe(0);
});
test("a second payment for the same order is refunded", async () => {
  const s = await person(), b = await person(), id = await paid(await listing(s), b);
  await E.markPaid(id, "pi_second", null); await E.runMoney();
  const j = await jobs(id); expect(j.map((x) => [x.kind, x.payment_ref, x.status])).toEqual([["refund", "pi_second", "done"]]); expect((await order(id)).refunded_cents).toBe(0);
});
test("offer accepted: the buyer's card is charged that price, and nobody else can accept it", async () => {
  const s = await person(), a = await person(), l = await listing(s), of = await offer(l, a, 80000);
  await expect(E.answerOffer(a, of, "accept")).rejects.toThrow(); await expect(E.answerOffer(await person(), of, "accept")).rejects.toThrow();
  const id = await E.answerOffer(s, of, "accept"); const o = await order(id!); expect([o.item_cents, o.status, o.total_cents]).toEqual([80000, "paid", 82000]); expect((await L(l.id)).status).toBe("sold");
});
test("counter-offer: only the buyer can accept it, at the countered price", async () => {
  const s = await person(), a = await person(), l = await listing(s), of = await offer(l, a, 70000);
  await expect(E.answerOffer(s, of, "counter", 100000)).rejects.toThrow(); await expect(E.answerOffer(s, of, "counter", 60000)).rejects.toThrow(); await E.answerOffer(s, of, "counter", 90000);
  await expect(E.answerOffer(s, of, "accept")).rejects.toThrow(); const id = await E.answerOffer(a, of, "accept"); expect((await order(id!)).item_cents).toBe(90000);
});
test("offers: refused, taken back, run out after two days, or lost when it sells", async () => {
  const s = await person(), a = await person(), b = await person(), l = await listing(s);
  let of = await offer(l, a, 70000); await E.answerOffer(s, of, "decline"); expect(await ostat(of)).toBe("declined");
  of = await offer(l, a, 71000); await expect(E.dropOffer(b, of)).rejects.toThrow(); await E.dropOffer(a, of); await expect(E.answerOffer(s, of, "accept")).rejects.toThrow();
  of = await offer(l, a, 72000); skipAhead(49 * HOUR); await expect(E.answerOffer(s, of, "accept")).rejects.toThrow(); await E.tick(); expect(await ostat(of)).toBe("expired");
  of = await offer(l, a, 73000); await paid(l, b); expect(await ostat(of)).toBe("lost");
  await expect(offer(await listing(s, { offers_ok: false }), a, 50000)).rejects.toThrow(/taking offers/); await expect(offer(await listing(s), a, 100000)).rejects.toThrow(/buy it now/);
});
test("accepted two offers at once on the last one: one sale", async () => {
  const s = await person(), a = await person(), b = await person(), l = await listing(s), x = await offer(l, a, 80000), y = await offer(l, b, 81000);
  const r = await Promise.allSettled([E.answerOffer(s, x, "accept"), E.answerOffer(s, y, "accept"), E.answerOffer(s, x, "accept")]); expect(r.filter((z) => z.status === "fulfilled").length).toBe(1);
});
test("accepted but the card fails: a day to pay, then back on sale", async () => {
  const s = await person(), a = await person(), l = await listing(s), of = await offer(l, a, 80000, "demo_declines"), id = (await E.answerOffer(s, of, "accept"))!;
  let o = await order(id); expect(o.status).toBe("pending_payment"); expect(o.checkout_url).toBeTruthy(); skipAhead(25 * HOUR); await E.tick(); o = await order(id); expect(o.status).toBe("cancelled"); const n = await L(l.id); expect([n.status, n.stock]).toEqual(["active", 1]);
});
test("nobody is charged more than they agreed to", async () => {
  const s = await person(), a = await person(), l = await listing(s), of = await offer(l, a, 80000); await sql`update profiles set gst_number = '1' where id = ${s}`;
  await expect(E.answerOffer(s, of, "accept")).rejects.toThrow(/taxes/); expect((await sql`select 1 from orders where listing_id = ${l.id}`).length).toBe(0);
});
test("auction: automatic bidding, earliest wins a tie, winner pays one step over the runner-up", async () => {
  const s = await person(), a = await person(), b = await person(), c = await person(), l = await auction(s);
  await expect(offer(l, a, 9900)).rejects.toThrow(/or more/); await offer(l, a, 50000); expect((await L(l.id)).price_cents).toBe(10000);
  await offer(l, b, 30000); expect((await L(l.id)).price_cents).toBe(30500);                 // a still leads
  await expect(offer(l, c, 30600)).rejects.toThrow(/or more/); await offer(l, c, 50000); expect((await L(l.id)).price_cents).toBe(50000);   // tie: a was first
  await expect(buy(l, c)).rejects.toThrow(/auction/); await expect(E.endListing(l.id, s)).rejects.toThrow(/bids/); await expect(offer(l, b, 90000)).rejects.toThrow(/already have a bid/);
  await E.raiseBid(b, l.id, 90000); expect((await L(l.id)).price_cents).toBe(51000); await E.raiseBid(b, l.id, 95000); expect((await L(l.id)).price_cents).toBe(51000);  // raising your own lead is free
  await expect(E.raiseBid(b, l.id, 40000)).rejects.toThrow(); const [m] = await sql<Offer[]>`select * from offers where listing_id = ${l.id} and buyer_id = ${b}`; await expect(E.dropOffer(b, m.id)).rejects.toThrow(/final/);
  skipAhead(7 * DAY + MIN); await expect(E.raiseBid(a, l.id, 200000)).rejects.toThrow(/ended/); await Promise.all([E.tick(), E.tick(), E.tick()]);
  const os = await sql<Order[]>`select * from orders where listing_id = ${l.id}`; expect(os.map((o) => [o.buyer_id, o.item_cents, o.status])).toEqual([[b, 51000, "paid"]]);
  await expect(E.buyerCancels(b, os[0].id)).rejects.toThrow(/winning bid/); expect((await L(l.id)).status).toBe("sold");
});
test("auction: no bids ends quietly; a winner who never pays ends it unsold", async () => {
  const s = await person(), a = await person(), none = await auction(s), l = await auction(s); await offer(l, a, 20000, "demo_declines"); skipAhead(7 * DAY + MIN); await E.tick(); expect((await L(none.id)).status).toBe("ended");
  skipAhead(25 * HOUR); await E.tick(); const n = await L(l.id); expect([n.status, n.stock]).toEqual(["ended", 1]);
});
test("a bid whose card is saved after the auction ends doesn't count", async () => {
  const s = await person(), a = await person(), l = await auction(s); await E.offerOrBid(a, { listingId: l.id, cents: 20000, fulfilment: "ship", quoteId: await quote(l, a) }); const [o] = await sql<Offer[]>`select * from offers where listing_id = ${l.id}`;
  skipAhead(8 * DAY); await E.cardSaved(o.id, "pm"); expect(await ostat(o.id)).toBe("lost"); expect((await L(l.id)).bids).toBe(0);
});
test("twenty people bid at the same moment: the highest maximum wins", async () => {
  const s = await person(), l = await auction(s), bs = await Promise.all(Array.from({ length: 20 }, () => person())), maxes = bs.map((_, i) => 12000 + i * 1000).sort(() => Math.random() - 0.5);
  await Promise.allSettled(bs.map((b, i) => offer(l, b, maxes[i]))); skipAhead(8 * DAY); await E.tick();
  const [o] = await sql<Order[]>`select * from orders where listing_id = ${l.id}`; expect(o.buyer_id).toBe(bs[maxes.indexOf(31000)]); expect(o.item_cents).toBeLessThanOrEqual(31000); expect(o.item_cents).toBeGreaterThanOrEqual(10000);
});
test("a price cut tells watchers; a rise doesn't, and stops a stale checkout", async () => {
  const s = await person(), a = await person(), l = await listing(s); await sql`insert into watches (profile_id, listing_id) values (${a}, ${l.id})`; await E.changePrice(s, l.id, 90000); await E.changePrice(s, l.id, 95000); await expect(E.changePrice(a, l.id, 5000)).rejects.toThrow();
  expect((await sql`select 1 from notifications where profile_id = ${a}`).length).toBe(1); await expect(E.buyNow(a, { listingId: l.id, quantity: 1, fulfilment: "pickup", expected: 90000 })).rejects.toThrow(/changed the price/);
});
test("buying outright cancels your own offer", async () => {
  const s = await person(), a = await person(), l = await listing(s, { quantity: 2, stock: 2 }), of = await offer(l, a, 50000); await paid(l, a); expect(await ostat(of)).toBe("cancelled");
});
test("never shipped: refunded, and three strikes pause the seller", async () => {
  const s = await person(), b = await person();
  for (let i = 0; i < 3; i++) { const id = await paid(await listing(s), b); skipAhead(8 * DAY); await E.tick(); const o = await order(id); expect([o.status, o.refunded_cents]).toEqual(["refunded", o.total_cents]); }
  expect((await sql`select suspended_at from profiles where id = ${s}`)[0].suspended_at).toBeTruthy();
  await expect(buy(await listing(s), b)).rejects.toThrow(/isn't selling/);
});
test("label printed but not scanned gets two more days, then a refund and a voided label", async () => {
  const s = await person(), b = await person(), id = await paid(await listing(s), b); await E.printLabel(s, id);
  skipAhead((await order(id)).act_by!.getTime() - now().getTime() + HOUR); await E.tick(); expect((await order(id)).status).toBe("paid");
  skipAhead(7 * DAY); await E.tick(); expect((await order(id)).status).toBe("refunded"); expect((await jobs(id)).map((j) => j.kind).sort()).toEqual(["refund", "void_label"]);
});
test("clicking print twice at once buys one label", async () => {
  const s = await person(), b = await person(), id = await paid(await listing(s), b);
  await Promise.allSettled([E.printLabel(s, id), E.printLabel(s, id)]); const t = (await order(id)).tracking_number; await E.printLabel(s, id); expect((await order(id)).tracking_number).toBe(t);
});
test("damaged: silent seller gets a return, buyer whole, seller owes shipping, next sale repays it", async () => {
  const s = await person(), b = await person(), id = await paid(await listing(s), b); await deliver(id, s);
  await expect(E.reportProblem(s, id, broken)).rejects.toThrow(); await expect(E.reportProblem(b, id, { ...broken, photos: [] })).rejects.toThrow(/photo/);
  await E.reportProblem(b, id, broken); skipAhead(4 * DAY + MIN); await E.tick();
  let p = await problem(id); expect(p.status).toBe("return_approved");
  await E.tracked(p.return_tracking!, "moving"); await E.tracked(p.return_tracking!, "delivered"); skipAhead(3 * DAY + MIN); await E.tick();
  const o = await order(id); expect([o.status, o.refunded_cents]).toEqual(["refunded", o.total_cents]);
  p = await problem(id); const owed = o.label_cents! + p.return_label_cents!;
  expect((await sql`select balance_owed_cents b from profiles where id = ${s}`)[0].b).toBe(owed);
  const id2 = await paid(await listing(s), b); await deliver(id2, s); await E.allGood(b, id2); await E.runMoney();
  expect((await order(id2)).seller_paid_cents).toBe(92000 - owed);
});
test("partial refund splits correctly", async () => {
  const s = await person(), b = await person(), id = await paid(await listing(s), b); await deliver(id, s); await E.reportProblem(b, id, broken);
  const p = await problem(id); await expect(E.sellerAnswers(s, p.id, { action: "partial", reply: "", cents: 95000, photos: [] })).rejects.toThrow();
  await E.sellerAnswers(s, p.id, { action: "partial", reply: "Sorry", cents: 20000, photos: [] }); await E.buyerAnswersPartial(b, p.id, true); await E.runMoney();
  const o = await order(id); expect([o.status, o.refunded_cents, o.seller_paid_cents, o.fee_cents]).toEqual(["completed", 20000, 80000 - 6400, 6400]);
});
test("changed mind: only if the seller allows it, buyer pays shipping both ways", async () => {
  const s = await person(), b = await person(), x = { reason: "changed_mind", details: "Bought the wrong size", photos: [] };
  const no = await paid(await listing(s), b); await deliver(no, s); await expect(E.reportProblem(b, no, x)).rejects.toThrow(/change of mind/);
  const id = await paid(await listing(s, { returns_ok: true }), b); await deliver(id, s); await E.reportProblem(b, id, x);
  const p = await problem(id); expect(p.status).toBe("return_approved"); await E.tracked(p.return_tracking!, "delivered"); skipAhead(3 * DAY + MIN); await E.tick();
  const o = await order(id); expect(o.refunded_cents).toBe(o.total_cents - 2000 - p.return_label_cents!);
  expect((await sql`select balance_owed_cents b from profiles where id = ${s}`)[0].b).toBe(0);
});
test("buyer approved to return but never sends it: seller is paid", async () => {
  const s = await person(), b = await person(), id = await paid(await listing(s), b); await deliver(id, s); await E.reportProblem(b, id, broken);
  await E.sellerAnswers(s, (await problem(id)).id, { action: "return", reply: "", photos: [] }); skipAhead(9 * DAY); await E.tick(); expect((await order(id)).seller_paid_cents).toBe(92000);
});
test("disagreement and lost parcels go to staff; only staff can rule", async () => {
  const s = await person(), b = await person(), a = await person({ is_admin: true }), id = await paid(await listing(s), b); await deliver(id, s); await E.reportProblem(b, id, broken);
  const p = await problem(id); await E.sellerAnswers(s, p.id, { action: "disagree", reply: "It was fine when I packed it", photos: [] });
  await expect(E.rule(s, p.id, "pay_seller")).rejects.toThrow(/staff/); await E.rule(a, p.id, "pay_seller"); await expect(E.rule(a, p.id, "refund")).rejects.toThrow(); await E.runMoney(); expect((await order(id)).seller_paid_cents).toBe(92000);
  const lost = await paid(await listing(s), b); await E.printLabel(s, lost); await E.tracked((await order(lost)).tracking_number!, "moving");
  await expect(E.reportProblem(b, lost, { reason: "not_arrived", details: "Nothing came at all", photos: [] })).rejects.toThrow(/on its way/);
  skipAhead(11 * DAY); await E.reportProblem(b, lost, { reason: "not_arrived", details: "Nothing came at all", photos: [] }); await E.rule(a, (await problem(lost)).id, "refund_and_pay_seller"); await E.runMoney();
  const o = await order(lost); expect([o.refunded_cents, o.seller_paid_cents]).toEqual([o.total_cents, 92000]);
});
test("pickup: right code pays the seller, five wrong ones lock it, buyer resets", async () => {
  const s = await person(), b = await person(), id = await paid(await listing(s), b, "pickup"); const c = (await order(id)).pickup_code!, bad = c === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) await expect(E.handOver(s, id, bad)).rejects.toThrow(/match/);
  await expect(E.handOver(s, id, c)).rejects.toThrow(/Too many/); await expect(E.newCode(s, id)).rejects.toThrow(); await E.newCode(b, id);
  await expect(E.handOver(b, id, (await order(id)).pickup_code!)).rejects.toThrow(); await E.handOver(s, id, (await order(id)).pickup_code!); await E.runMoney(); expect((await order(id)).seller_paid_cents).toBe(92000);
});
test("pickup no-shows: buyer gets one more chance then a capped fee; seller gets a strike", async () => {
  const s = await person(), b = await person(), id = await paid(await listing(s), b, "pickup"); const at = () => new Date(now().getTime() + HOUR);
  await E.setPickup(b, id, at()); await expect(E.noShow(s, id)).rejects.toThrow(/30 minutes/); skipAhead(2 * HOUR); await E.noShow(s, id); expect((await order(id)).status).toBe("paid");
  await expect(E.buyerCancels(b, id)).rejects.toThrow(); await E.setPickup(s, id, at()); skipAhead(2 * HOUR); await E.noShow(s, id); await E.runMoney();
  const o = await order(id); expect([o.status, o.refunded_cents, o.seller_paid_cents]).toEqual(["refunded", 97500, 2500]); expect((await L(o.listing_id)).status).toBe("active");
  const id2 = await paid(await listing(s), b, "pickup"); await E.setPickup(b, id2, at()); skipAhead(2 * HOUR); await E.noShow(b, id2); expect((await sql`select count(*)::int n from strikes where profile_id = ${s}`)[0].n).toBe(1);
});
test("cancelling: buyer within the hour, seller costs a strike unless the buyer asked", async () => {
  const s = await person(), b = await person(), l = await listing(s), id = await paid(l, b); await E.buyerCancels(b, id); expect([(await L(l.id)).status, (await L(l.id)).stock]).toEqual(["active", 1]);
  const id2 = await paid(l, b); skipAhead(2 * HOUR); await expect(E.buyerCancels(b, id2)).rejects.toThrow(/hour/); await E.sellerCancels(s, id2, true);
  expect((await sql`select count(*)::int n from strikes where profile_id = ${s}`)[0].n).toBe(1); expect((await L(l.id)).status).toBe("ended");
});
test("bank dispute before payout freezes it; losing means no payout and no double refund", async () => {
  const s = await person(), b = await person(), id = await paid(await listing(s), b); await deliver(id, s); await E.chargeback("pi_" + id, "dp_1", "open"); skipAhead(5 * DAY); await E.tick();
  expect((await order(id)).seller_paid_cents).toBe(0); await E.chargeback("pi_" + id, "dp_1", "lost"); skipAhead(DAY); await E.tick(); expect((await order(id)).seller_paid_cents).toBe(0); expect((await jobs(id))[0].status).toBe("done");
});
test("bank dispute after payout claws it back, or becomes a debt; winning returns it", async () => {
  const s = await person(), b = await person(), id = await paid(await listing(s), b); await deliver(id, s); await E.allGood(b, id); await E.runMoney();
  const spy = vi.spyOn(pay(), "clawback").mockResolvedValue(null); await E.chargeback("pi_" + id, "dp_2", "open"); await E.runMoney(); expect(spy).toHaveBeenCalledOnce();
  expect((await sql`select balance_owed_cents b from profiles where id = ${s}`)[0].b).toBe(92000); await E.chargeback("pi_" + id, "dp_2", "won"); await E.runMoney();
  expect((await sql`select balance_owed_cents b from profiles where id = ${s}`)[0].b).toBe(0);
});
test("Stripe is down: the refund waits, retries with the same key, and sends once", async () => {
  const s = await person(), b = await person(), id = await paid(await listing(s), b); await E.buyerCancels(b, id);
  const spy = vi.spyOn(pay(), "refund").mockRejectedValueOnce(new Error("down")); await E.runMoney(); expect((await order(id)).refunded_cents).toBe(0);
  skipAhead(10 * MIN); await Promise.all([E.runMoney(), E.runMoney(), E.runMoney()]); expect(spy).toHaveBeenCalledTimes(2); expect(spy.mock.calls[0][2]).toBe(spy.mock.calls[1][2]); expect((await order(id)).refunded_cents).toBe((await order(id)).total_cents);
});
test("the database refuses impossible moves and edits to the books", async () => {
  const s = await person(), b = await person(), id = await paid(await listing(s), b); await E.buyerCancels(b, id);
  await expect(sql`update orders set status = 'paid' where id = ${id}`).rejects.toThrow(/cannot go/); await expect(sql`update ledger set amount_cents = 0`).rejects.toThrow(/append only/);
});
test("chaos: random actions at the same moment never invent stock or money, or deadlock", async () => {
  const { Oops } = await import("@/lib/server/mode");
  const staff = await person({ is_admin: true }), sellers = await Promise.all([person({ gst_number: "1" }), person()]), buyers = await Promise.all(Array.from({ length: 8 }, () => person()));
  const ls = await Promise.all(Array.from({ length: 6 }, (_, i) => listing(sellers[i % 2], { quantity: 3, stock: 3, returns_ok: true }))), auc = await Promise.all([auction(sellers[0]), auction(sellers[1])]), ids = [...ls, ...auc].map((l) => l.id), pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)], odd: string[] = [];
  const act = async () => {
    const [o] = await sql<Order[]>`select * from orders where listing_id in ${sql(ids)} order by random() limit 1`, l = await L(pick(ids)), b = pick(buyers), r = Math.floor(Math.random() * 20);
    if (l.format === "auction" && r < 8) return offer(l, b, 12000 + Math.floor(Math.random() * 90000)).catch((e) => { if (/already have/.test(e.message)) return E.raiseBid(b, l.id, 100000 + Math.floor(Math.random() * 90000)); throw e; });
    if (r < 4 || !o) return buy(l, b, pick(["ship", "pickup"] as const)); if (r < 6) { const of = await offer(l, b, 41000 + Math.floor(Math.random() * 50000), pick(["ok", "demo_declines"])); return Math.random() < 0.5 ? E.answerOffer(l.seller_id, of, "accept") : E.answerOffer(l.seller_id, of, "counter", 95000).then(() => E.answerOffer(b, of, "accept")); }
    if (r < 9) return E.markPaid(o.id, pick(["pi_" + o.id, "pi_" + o.id, "pi_x" + o.id]), null); if (r === 9) return E.buyerCancels(o.buyer_id, o.id); if (r === 10) return E.sellerCancels(o.seller_id, o.id, true); if (r === 11) return E.printLabel(o.seller_id, o.id);
    if (r < 14 && o.tracking_number) return E.tracked(o.tracking_number, pick(["moving", "delivered", "delivered", "failed"] as const)); if (r === 14 && o.pickup_code) return E.handOver(o.seller_id, o.id, o.pickup_code); if (r === 15) return E.reportProblem(o.buyer_id, o.id, broken);
    const p = await problem(o.id); if (r === 16 && p) return p.status === "with_us" ? E.rule(staff, p.id, pick(["refund", "pay_seller", "partial"] as const), 5000) : E.sellerAnswers(o.seller_id, p.id, { action: pick(["refund", "return", "disagree"] as const), reply: "Here is my answer", photos: [] });
    if (r === 17 && o.payment_ref) return E.chargeback(o.payment_ref, "dp", pick(["open", "won", "lost"] as const)); if (r === 18) skipAhead(pick([MIN, HOUR, DAY / 2])); return E.tick();
  };
  for (let i = 0; i < 40; i++) for (const x of await Promise.allSettled(Array.from({ length: 12 }, act))) if (x.status === "rejected" && !(x.reason instanceof Oops) && !/one_live_offer|one_open_hold/.test(x.reason.message)) odd.push(x.reason.message);
  await sql`update orders set chargeback_status = 'won' where chargeback_status = 'open' and listing_id in ${sql(ids)}`; for (let i = 0; i < 25; i++) { skipAhead(4 * DAY); await E.tick(); }
  expect(odd).toEqual([]);
  for (const r of await sql<{ quantity: number; stock: number; out: number }[]>`select l.quantity, l.stock, coalesce((select sum(quantity)::int from orders o where o.listing_id = l.id and o.status not in ('cancelled','refunded')), 0) out from listings l where id in ${sql(ids)}`) expect(r.stock + r.out).toBeLessThanOrEqual(r.quantity);
  expect((await sql`select id from money_jobs where status <> 'done'`).length).toBe(0);
}, 60000);
test("no order ever pays out more than it took in", async () => {
  const bad = await sql`select number from orders where payment_ref is not null and cancel_reason is distinct from 'lost_by_carrier' and refunded_cents + seller_paid_cents > total_cents`;
  expect(bad.length).toBe(0);
});
