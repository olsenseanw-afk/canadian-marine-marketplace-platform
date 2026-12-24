"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import * as C from "@/lib/config";
import { hideContact, itemRules, money, toCents } from "@/lib/domain";
import { parsePostal } from "@/lib/geo";
import { limit, mustMe, safeNext, supabase } from "@/lib/server/auth";
import { DAY, HOUR, now, plus, skipAhead } from "@/lib/server/clock";
import { sql } from "@/lib/server/db";
import * as E from "@/lib/server/engine";
import { APP_URL, DEMO, Oops } from "@/lib/server/mode";
import { pay } from "@/lib/server/pay";
import * as ship from "@/lib/server/ship";
import type { Address, Listing, Order, Profile } from "@/lib/server/types";

export type State = { error?: string; ok?: string; quotes?: { id: string; name: string; days: number | null; cents: number; gst: number; pst: number }[]; email?: string } | null;
const S = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
/** Expected problems become a message beside the button. Anything else is logged, and the person gets a plain apology. */
async function run(f: () => Promise<State | void>): Promise<State> {
  try { const r = await f(); revalidatePath("/", "layout"); return r ?? null; }
  catch (e) { unstable_rethrow(e); if (e instanceof Oops) return { error: e.message }; console.error(e); return { error: "Something went wrong on our side. Nothing was charged by this step. Please try again." }; }
}
const uuid = (v: string) => { if (!z.uuid().safeParse(v).success) throw new Oops("That link doesn't look right."); return v; };
function photosOf(f: FormData, p: Profile, keep: string[] = []) {
  const all = f.getAll("photos").map(String).slice(0, 10);
  const base = DEMO ? `/api/upload?f=${p.id}/` : `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/photos/${p.id}/`;
  if (all.some((u) => !u.startsWith(base) && !keep.includes(u))) throw new Oops("Please add that photo again.");
  return all;
}
function addressOf(f: FormData): Address {
  const pc = parsePostal(S(f, "postal"));
  if (!pc) throw new Oops("Check the postal code. It should look like L9Y 3Z2.");
  const a = { name: S(f, "name"), phone: S(f, "phone"), line1: S(f, "line1"), line2: S(f, "line2"), city: S(f, "city"), province: pc.province, postal: pc.postal };
  if (!a.name || !a.line1 || !a.city) throw new Oops("Please fill in the name, street and city.");
  if (a.phone.replace(/\D/g, "").length < 10) throw new Oops("Carriers need a phone number with an area code.");
  if (Object.values(a).some((v) => v.length > 120)) throw new Oops("That address is too long.");
  return a;
}

// ── Signing in
export async function sendCode(_: State, f: FormData) { return run(async () => {
  const email = S(f, "email").toLowerCase();
  if (!z.email().safeParse(email).success) throw new Oops("Check the email address.");
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) throw new Oops("Sign-in isn't switched on yet.");
  const { error } = await (await supabase()).auth.signInWithOtp({ email, options: { emailRedirectTo: `${APP_URL}/auth/callback` } });
  if (error) { console.error("otp", error); throw new Oops("We couldn't send the code. Wait a minute and try again."); }
  return { email };
}); }
export async function checkCode(_: State, f: FormData) { return run(async () => {
  const email = S(f, "email");
  const { error } = await (await supabase()).auth.verifyOtp({ email, token: S(f, "code").replace(/\D/g, ""), type: "email" });
  if (error) return { email, error: "That code didn't work. Check it, or ask for a new one." };
  redirect(safeNext(f.get("next")));
}); }
export async function signOut() { if (DEMO) (await cookies()).delete("demo_user"); else await (await supabase()).auth.signOut(); redirect("/"); }

// ── Account
export async function saveAccount(_: State, f: FormData) { return run(async () => {
  const p = await mustMe("/account"), a = addressOf(f), dealer = S(f, "kind") === "dealer", gst = S(f, "gst").toUpperCase().replace(/\s/g, "");
  if (dealer && !S(f, "business")) throw new Oops("Add your business name.");
  if (gst && !/^\d{9}RT\d{4}$/.test(gst)) throw new Oops("A GST/HST number looks like 123456789RT0001.");
  await sql`update profiles set display_name = ${a.name}, phone = ${a.phone}, line1 = ${a.line1}, line2 = ${a.line2 || null}, city = ${a.city}, province = ${a.province}, postal_code = ${a.postal},
    kind = ${dealer ? "dealer" : "individual"}, business_name = ${dealer ? S(f, "business").slice(0, 80) : null}, gst_number = ${gst || null} where id = ${p.id}`;
  return { ok: "Saved." };
}); }
export async function startPayouts() { return run(async () => {
  const p = await mustMe("/account");
  if (!p.line1) throw new Oops("Save your name and address first.");
  if (!C.SELLER_PROVINCES.includes(p.province!)) throw new Oops("For now, sellers need to be in Ontario. We'll open other provinces next.");
  redirect(await pay().onboard(p));
}); }
export async function markRead() { const p = await mustMe("/"); await sql`update notifications set read_at = now() where profile_id = ${p.id} and read_at is null`; revalidatePath("/", "layout"); }

// ── Listings
function listingFields(f: FormData, p: Profile, old?: Listing) {
  const auction = S(f, "format") === "auction", price = toCents(S(f, "price")), days = Number(S(f, "days"));
  const title = S(f, "title"), description = S(f, "description"), category = S(f, "category");
  if (title.length < 5 || title.length > 120) throw new Oops("Give it a title between 5 and 120 characters.");
  if (!C.CATEGORIES.some((c) => c.id === category)) throw new Oops("Choose a category.");
  if (!C.CONDITIONS[S(f, "condition")]) throw new Oops("Choose its condition.");
  if (!(price >= C.MIN_PRICE && price <= C.MAX_PRICE)) throw new Oops(`The ${auction ? "opening bid" : "price"} can be ${money(C.MIN_PRICE)} to ${money(C.MAX_PRICE)}. Sell small things as a lot.`);
  if (auction && !(C.AUCTION_DAYS as readonly number[]).includes(days)) throw new Oops("Choose how long the auction runs.");
  const quantity = auction ? 1 : Number(S(f, "quantity") || 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) throw new Oops("Quantity can be 1 to 999.");
  const num = (k: string, mul = 1) => { const v = Number(S(f, k)); return v > 0 && v < 10_000 ? Math.ceil(v * mul) : null; };
  const text = `${title} ${description}`;
  if (hideContact(text).hit) throw new Oops("Please take phone numbers, emails, links and payment details out of the listing. Buyers can ask questions here.");
  return { title, description: description.slice(0, 5000), category, condition: S(f, "condition"), brand: S(f, "brand").slice(0, 60) || null, part_number: S(f, "part_number").slice(0, 60) || null, fits: S(f, "fits").slice(0, 300) || null, sku: S(f, "sku").slice(0, 60) || null,
    serial_number: S(f, "serial").slice(0, 60) || null, photos: photosOf(f, p, old?.photos), format: auction ? "auction" : "fixed", price_cents: price, start_cents: auction ? price : null, days: auction ? days : null, offers_ok: !auction && f.get("offers") === "on", quantity, stock: quantity,
    ships: f.get("ships") === "on", pickup: f.get("pickup") === "on", returns_ok: f.get("returns") === "on", weight_g: num("weight", 1000), length_cm: num("length"), width_cm: num("width"), height_cm: num("height") };
}
function publishable(l: Pick<Listing, "title" | "description" | "category" | "photos" | "ships" | "pickup" | "serial_number" | "weight_g" | "length_cm" | "width_cm" | "height_cm">, p: Profile) {
  if (p.suspended_at) throw new Oops("Selling is paused on your account. Reply to our email to sort it out.");
  if (!p.payouts_ready) throw new Oops("Set up how you get paid first, on your account page. Your draft is saved.");
  if (!C.SELLER_PROVINCES.includes(p.province ?? "")) throw new Oops("For now, sellers need to be in Ontario.");
  const r = itemRules(l.category, `${l.title} ${l.description}`);
  if (r.banned) throw new Oops("Expired safety gear and items with missing serial numbers can't be sold here.");
  if (!l.photos.length) throw new Oops("Add at least one photo.");
  if (r.serial && !l.serial_number) throw new Oops("Motors and electronics need a serial number. Buyers see only that you gave one.");
  if (!l.ships && !l.pickup) throw new Oops("Choose shipping, pickup or both.");
  if (l.ships && r.pickupOnly) throw new Oops("This kind of item is pickup only: motors are too big, and batteries, fuel parts, flares and paints can't go by regular mail. Untick shipping.");
  if (l.ships && !(l.weight_g && l.length_cm && l.width_cm && l.height_cm)) throw new Oops("Add the packed weight and size so we can price the shipping.");
  if (l.ships && l.weight_g! > C.MAX_SHIP_GRAMS) throw new Oops("Over 30 kg is pickup only for now. Untick shipping.");
}
async function publish(l: Listing, p: Profile) {
  publishable(l, p);
  const g = parsePostal(p.postal_code!), t = now();
  try {
    const r = await sql`update listings set status = 'active', starts_at = ${t}, ends_at = ${l.format === "auction" ? plus(l.days! * DAY, t) : null}, lat = ${g?.lat ?? null}, lng = ${g?.lng ?? null}, city = ${p.city}, province = ${p.province} where id = ${l.id} and status = 'draft'`;
    if (!r.count) throw new Oops("This is already published.");
  } catch (e) { if ((e as { code?: string }).code === "23505") throw new Oops("Something with that serial number is already for sale here. If that's your item, tell us: it may be a stolen listing."); throw e; }
}
export async function saveListing(_: State, f: FormData) { return run(async () => {
  const p = await mustMe("/sell"), id = S(f, "id");
  await limit(p.id, "listing", 600, DAY);
  let old: Listing | undefined;
  if (id) { [old] = await sql<Listing[]>`select * from listings where id = ${uuid(id)} and seller_id = ${p.id} and status = 'draft'`; if (!old) throw new Oops("Only drafts can be edited."); }
  const v = listingFields(f, p, old);
  const [l] = old ? await sql<Listing[]>`update listings set ${sql(v as never)} where id = ${old.id} and status = 'draft' returning *` : await sql<Listing[]>`insert into listings ${sql({ ...v, seller_id: p.id } as never)} returning *`;
  if (S(f, "go") === "publish") {
    try { await publish(l, p); } catch (e) { if (e instanceof Oops && !old) redirect(`/sell/${l.id}?why=${encodeURIComponent(e.message)}`); throw e; }
    redirect(`/item/${l.id}?new=1`);
  }
  redirect("/sell?saved=1");
}); }
export async function publishDrafts() { return run(async () => {
  const p = await mustMe("/sell"), ds = await sql<Listing[]>`select * from listings where seller_id = ${p.id} and status = 'draft' limit 500`;
  let n = 0; let why = "";
  for (const l of ds) try { await publish(l, p); n++; } catch (e) { if (!(e instanceof Oops)) throw e; why = e.message; }
  return n === ds.length ? { ok: `${n} now for sale.` } : { error: `${n} now for sale. ${ds.length - n} still need something: ${why}` };
}); }
const Row = z.object({ title: z.string(), sku: z.string().optional(), price: z.string(), quantity: z.string().optional(), brand: z.string().optional(), part: z.string().optional(), description: z.string().optional() });
export async function importRows(_: State, f: FormData) { return run(async () => {
  const p = await mustMe("/sell/import");
  const rows = z.array(Row).max(500).safeParse(JSON.parse(S(f, "rows") || "[]"));
  if (!rows.success || !rows.data.length) throw new Oops("Choose a file with up to 500 rows.");
  const at = Number(S(f, "at")), category = S(f, "category");
  if (!(at >= 5 && at <= 100) || !C.CATEGORIES.some((c) => c.id === category)) throw new Oops("Check the price choices.");
  await limit(p.id, "import", 10, DAY);
  const heavy = itemRules(category, "").pickupOnly;
  const made = rows.data.flatMap((r) => {
    const price = toCents(r.price), title = r.title.trim().slice(0, 120), q = Math.min(999, Math.max(1, Math.floor(Number(r.quantity) || 1)));
    const ask = Math.round((price * at) / 10000) * 100;
    if (title.length < 5 || !(ask >= C.MIN_PRICE && ask <= C.MAX_PRICE)) return [];
    return [{ seller_id: p.id, title, sku: r.sku?.slice(0, 60) || null, brand: r.brand?.slice(0, 60) || null, part_number: r.part?.slice(0, 60) || null, description: hideContact(r.description ?? "").text.slice(0, 5000), category, condition: S(f, "condition") === "used" ? "used" : "new", price_cents: ask, offers_ok: f.get("offers") === "on", quantity: q, stock: q, ships: !heavy, pickup: true }];
  });
  if (made.length) await sql`insert into listings ${sql(made as never)}`;
  redirect(`/sell?imported=${made.length}&skipped=${rows.data.length - made.length}`);
}); }
export async function listingDo(_: State, f: FormData) { return run(async () => {
  const p = await mustMe("/sell"), id = uuid(S(f, "id")), what = S(f, "do");
  if (what === "end") { await E.endListing(id, p.id); return { ok: "Taken down." }; }
  if (what === "delete") { await sql`delete from listings where id = ${id} and seller_id = ${p.id} and status = 'draft'`; redirect("/sell"); }
  if (what === "again") {
    const [n] = await sql<{ id: string }[]>`insert into listings (seller_id, title, description, category, condition, brand, part_number, fits, sku, serial_number, photos, format, price_cents, start_cents, offers_ok, days, quantity, stock, ships, pickup, weight_g, length_cm, width_cm, height_cm, returns_ok)
      select seller_id, title, description, category, condition, brand, part_number, fits, sku, serial_number, photos, format, coalesce(start_cents, price_cents), start_cents, offers_ok, days, greatest(1, stock), greatest(1, stock), ships, pickup, weight_g, length_cm, width_cm, height_cm, returns_ok
      from listings where id = ${id} and seller_id = ${p.id} and status in ('ended','sold') returning id`;
    if (!n) throw new Oops("That listing can't be listed again."); redirect(`/sell/${n.id}`);
  }
  if (what === "price") { await E.changePrice(p.id, id, toCents(S(f, "price"))); return { ok: "Price changed. If it went down, everyone watching has been told." }; }
}); }

// ── Questions, reports
export async function ask(_: State, f: FormData) { return run(async () => {
  const id = uuid(S(f, "id")), p = await mustMe(`/item/${id}`), body = S(f, "body");
  if (body.length < 3 || body.length > 1000) throw new Oops("Write your question first.");
  const [l] = await sql<Listing[]>`select * from listings where id = ${id} and status = 'active'`; if (!l) throw new Oops("This listing has ended.");
  await limit(p.id, "ask", 20, DAY); const h = hideContact(body);
  await sql`insert into questions (listing_id, asker_id, body) values (${id}, ${p.id}, ${h.text})`;
  await E.tell(sql, l.seller_id, `Question about ${l.title}`, h.text, `/item/${id}#questions`);
  return { ok: h.hit ? "Sent, with contact details hidden. You can swap those once you've paid." : "Sent. We'll tell you when they answer." };
}); }
export async function answer(_: State, f: FormData) { return run(async () => {
  const p = await mustMe("/sell"), h = hideContact(S(f, "body").slice(0, 1000)); if (!h.text) throw new Oops("Write your answer first.");
  const [q] = await sql<{ asker_id: string; listing_id: string; title: string }[]>`update questions q set answer = ${h.text}, answered_at = now() from listings l where q.id = ${uuid(S(f, "id"))} and l.id = q.listing_id and l.seller_id = ${p.id} returning q.asker_id, q.listing_id, l.title`;
  if (!q) throw new Oops("That question isn't yours to answer.");
  await E.tell(sql, q.asker_id, `Answered: ${q.title}`, h.text, `/item/${q.listing_id}#questions`); return { ok: "Answered." };
}); }
export async function report(_: State, f: FormData) { return run(async () => {
  const id = uuid(S(f, "id")), p = await mustMe(`/item/${id}`); if (!S(f, "reason")) throw new Oops("Choose a reason.");
  await limit(p.id, "report", 20, DAY);
  await sql`insert into reports (listing_id, reporter_id, reason, details) values (${id}, ${p.id}, ${S(f, "reason").slice(0, 40)}, ${S(f, "details").slice(0, 1000)}) on conflict do nothing`;
  return { ok: "Thank you. We'll look at it today." };
}); }

// ── Buying
export async function getQuotes(_: State, f: FormData) { return run(async () => {
  const id = uuid(S(f, "id")), p = await mustMe(`/item/${id}`), a = addressOf(f), quantity = Math.max(1, Math.floor(Number(S(f, "quantity")) || 1));
  if (a.province === "QC") throw new Oops("We don't ship to Quebec yet. We're working on the site in French first.");
  if (!C.BUYER_PROVINCES.includes(a.province)) throw new Oops("We don't ship there yet.");
  const [l] = await sql<Listing[]>`select * from listings where id = ${id} and status = 'active'`; if (!l?.ships) throw new Oops("This item can't be shipped.");
  if (quantity > l.stock) throw new Oops(`Only ${l.stock} left.`);
  await limit(p.id, "quote", 60, HOUR);
  const seller = await E.profile(sql, l.seller_id);
  const rs = await ship.rates(E.sellerAddress(seller), a, E.parcel(l, quantity), l.price_cents * quantity);
  if (!rs.length) throw new Oops("No carrier can take this to that address. Pickup may still work.");
  if (!p.line1) await sql`update profiles set display_name = ${a.name}, phone = ${a.phone}, line1 = ${a.line1}, line2 = ${a.line2 || null}, city = ${a.city}, province = ${a.province}, postal_code = ${a.postal} where id = ${p.id} and line1 is null`;
  const { PROVINCES } = C, tax = PROVINCES[a.province];
  const quotes = [];
  for (const r of rs) {
    const [q] = await sql<{ id: string }[]>`insert into quotes (listing_id, buyer_id, quantity, address, service, cents, days, created_at) values (${id}, ${p.id}, ${quantity}, ${sql.json(a as never)}, ${r.service}, ${r.cents}, ${r.days}, ${now()}) returning id`;
    quotes.push({ id: q.id, name: r.name, days: r.days, cents: r.cents, gst: seller.gst_number ? tax.gst : 0, pst: process.env.COLLECT_PST === "1" ? tax.pst : 0 });
  }
  return { quotes };
}); }
export async function buy(_: State, f: FormData) { return run(async () => {
  const id = uuid(S(f, "id")), p = await mustMe(`/item/${id}`), how = S(f, "how") === "pickup" ? "pickup" as const : "ship" as const;
  const quoteId = how === "ship" ? uuid(S(f, "quote")) : undefined;
  if (S(f, "offer") === "1") redirect(await E.offerOrBid(p.id, { listingId: id, cents: toCents(S(f, "price")), fulfilment: how, quoteId }));
  const r = await E.buyNow(p.id, { listingId: id, quantity: Math.max(1, Math.floor(Number(S(f, "quantity")) || 1)), fulfilment: how, quoteId, expected: Number(S(f, "expected")) || 0 });
  redirect(r.url);
}); }
export async function offerDo(_: State, f: FormData) { return run(async () => {
  const p = await mustMe("/orders"), id = uuid(S(f, "id")), what = S(f, "do");
  if (what === "take_back") { await E.dropOffer(p.id, id); return { ok: "Taken back. Your card won't be used." }; }
  if (what === "raise") { await E.raiseBid(p.id, id, toCents(S(f, "amount"))); return { ok: "Your new maximum is in." }; }
  const order = await E.answerOffer(p.id, id, z.enum(["accept", "decline", "counter"]).parse(what), toCents(S(f, "amount")));
  if (order) redirect(`/orders/${order}`);
  return { ok: what === "counter" ? "Counter-offer sent." : "Declined." };
}); }
export async function watch(f: FormData) {
  const id = uuid(S(f, "id")), p = await mustMe(`/item/${id}`);
  const off = await sql`delete from watches where profile_id = ${p.id} and listing_id = ${id}`;
  if (!off.count) await sql`insert into watches (profile_id, listing_id) select ${p.id}, id from listings where id = ${id} and status = 'active' and seller_id <> ${p.id} on conflict do nothing`;
  revalidatePath("/", "layout");
}

// ── After buying: one action, one button name each
export async function orderDo(_: State, f: FormData) { return run(async () => {
  const id = uuid(S(f, "id")), p = await mustMe(`/orders/${id}`), pid = () => uuid(S(f, "problem"));
  switch (S(f, "do")) {
    case "abandon": { const [o] = await sql<Order[]>`select * from orders where id = ${id} and buyer_id = ${p.id}`; if (o) await E.release(id, "buyer_left"); return; }
    case "buyer_cancel": await E.buyerCancels(p.id, id); return;
    case "seller_cancel": await E.sellerCancels(p.id, id, S(f, "why") === "asked"); return;
    case "label": await E.printLabel(p.id, id); return;
    case "pickup_time": { const d = torontoTime(S(f, "at")); if (!d) throw new Oops("Choose a day and time."); await E.setPickup(p.id, id, d); return { ok: "Set. We've told them." }; }
    case "new_code": await E.newCode(p.id, id); return;
    case "hand_over": await E.handOver(p.id, id, S(f, "code")); return;
    case "no_show": await E.noShow(p.id, id); return;
    case "all_good": await E.allGood(p.id, id); return;
    case "problem": await E.reportProblem(p.id, id, { reason: S(f, "reason"), details: S(f, "details").slice(0, 2000), photos: photosOf(f, p) }); return;
    case "seller_answer": await E.sellerAnswers(p.id, pid(), { action: z.enum(["refund", "return", "partial", "disagree"]).parse(S(f, "answer")), reply: S(f, "reply").slice(0, 2000), cents: toCents(S(f, "amount")) || undefined, photos: photosOf(f, p) }); return;
    case "partial_yes": case "partial_no": await E.buyerAnswersPartial(p.id, pid(), S(f, "do") === "partial_yes"); return;
    case "rule": await E.rule(p.id, pid(), z.enum(["refund", "refund_and_pay_seller", "pay_seller", "partial", "return"]).parse(S(f, "ruling")), toCents(S(f, "amount")) || 0); return;
    case "message": {
      const body = S(f, "body").slice(0, 2000); if (!body) throw new Oops("Write a message first.");
      const [o] = await sql<Order[]>`select * from orders where id = ${id} and ${p.id} in (buyer_id, seller_id) and payment_ref is not null`; if (!o) throw new Oops("You can message each other once it's paid.");
      await limit(p.id, "message", 100, DAY);
      await sql`insert into messages (order_id, sender_id, body, created_at) values (${id}, ${p.id}, ${body}, ${now()})`;
      await E.tell(sql, p.id === o.buyer_id ? o.seller_id : o.buyer_id, `Message about ${o.item.title}`, body, `/orders/${id}#messages`); return;
    }
    case "rate": {
      const r = await sql`insert into ratings (order_id, seller_id, good, comment) select id, seller_id, ${S(f, "good") === "yes"}, ${hideContact(S(f, "comment").slice(0, 500)).text || null} from orders where id = ${id} and buyer_id = ${p.id} and status in ('completed','refunded') and payment_ref is not null on conflict do nothing`;
      if (!r.count) throw new Oops("You've already rated this one."); return { ok: "Thanks. That helps the next buyer." };
    }
  }
}); }
/** "2027-05-01T14:30" from a date field, read as Ontario time, since that's where pickups are. */
function torontoTime(v: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v)) return null;
  for (const off of ["-04:00", "-05:00"]) { const d = new Date(`${v}:00${off}`); if (d.toLocaleString("sv-SE", { timeZone: "America/Toronto" }).slice(0, 16).replace(" ", "T") === v) return d; }
  return new Date(`${v}:00-05:00`);
}

// ── Staff
export async function adminDo(_: State, f: FormData) { return run(async () => {
  const p = await mustMe("/admin"); if (!p.is_admin) throw new Oops("Only staff can do that.");
  const id = uuid(S(f, "id"));
  switch (S(f, "do")) {
    case "retry": await sql`update money_jobs set status = 'queued', attempts = 0, next_try_at = ${now()} where id = ${id} and status = 'failed'`; await E.runMoney(); return { ok: "Sent again." };
    case "take_down": await sql.begin(async (tx) => {
      const [l] = await tx<Listing[]>`update listings set status = 'removed' where id = ${id} returning *`; await tx`update reports set closed_at = now() where listing_id = ${id}`;
      const gone = await tx<{ buyer_id: string }[]>`update offers set status = 'lost' where listing_id = ${id} and status in ('needs_card','waiting','countered') returning buyer_id`;
      for (const g of gone) await E.tell(tx, g.buyer_id, `No longer for sale: ${l.title}`, "We took this listing down. You weren't charged.", "/");
      await E.tell(tx, l.seller_id, `Taken down: ${l.title}`, "It broke our rules. Reply to this email if that's a mistake.", "/sell"); }); return { ok: "Taken down." };
    case "dismiss": await sql`update reports set closed_at = now() where listing_id = ${id}`; return { ok: "Closed." };
    case "pause": await sql`update profiles set suspended_at = now() where id = ${id}`; return { ok: "Paused." };
    case "unpause": await sql`update profiles set suspended_at = null where id = ${id}`; await sql`delete from strikes where profile_id = ${id}`; return { ok: "Selling again." };
    case "owes": { const c = toCents(S(f, "amount")); if (!(c > 0)) throw new Oops("Enter an amount.");
      await sql.begin(async (tx) => { await tx`update profiles set balance_owed_cents = balance_owed_cents + ${c} where id = ${id}`; await tx`insert into ledger (profile_id, kind, amount_cents, note) values (${id}, 'seller_owes', ${c}, ${`carrier adjustment, entered by ${p.id}`})`; }); return { ok: "Added." }; }
  }
}); }

// ── Demo only
const demoOnly = () => { if (!DEMO) throw new Error("not available"); };
export async function demoAs(f: FormData) { demoOnly(); (await cookies()).set("demo_user", uuid(S(f, "id")), { httpOnly: true, sameSite: "lax", path: "/" }); redirect(safeNext(f.get("next"))); }
export async function demoSkip(f: FormData) { demoOnly(); skipAhead(Number(S(f, "days")) * DAY); await E.tick(); await E.runMoney(); revalidatePath("/", "layout"); }
export async function demoPay(f: FormData) { demoOnly(); const id = uuid(S(f, "id")); if (S(f, "go") === "pay") await E.markPaid(id, `demo_pi_${id}`, `demo_ch_${id}`); redirect(`/orders/${id}${S(f, "go") === "pay" ? "?paid=1" : ""}`); }
export async function demoCard(f: FormData) { demoOnly(); const id = uuid(S(f, "id")); if (S(f, "go") !== "back") await E.cardSaved(id, S(f, "go") === "bad" ? "demo_declines" : "demo_ok"); const [o] = await sql`select listing_id from offers where id = ${id}`; redirect(`/item/${o.listing_id}?sent=1`); }
export async function demoOnboard() { demoOnly(); const p = await mustMe("/account"); await sql`update profiles set stripe_account_id = ${"demo_acct_" + p.id}, payouts_ready = true where id = ${p.id}`; redirect("/account?payouts=back"); }
export async function demoCarrier(f: FormData) { demoOnly(); await E.tracked(S(f, "n"), S(f, "s") as ship.Track); await E.runMoney(); revalidatePath("/", "layout"); }
