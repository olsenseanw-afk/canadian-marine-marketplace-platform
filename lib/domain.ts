import * as C from "./config";

export const money = (cents: number) =>
  new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
export const TZ = "America/Toronto";
export const day = (d: Date | string) => new Date(d).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: TZ });
export const dayTime = (d: Date | string) => new Date(d).toLocaleString("en-CA", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: TZ, timeZoneName: "short" });

/** Dollars typed by a person, to cents. NaN if it isn't an amount. */
export function toCents(v: unknown): number {
  const s = String(v ?? "").replace(/[$,\s]|CAD/gi, "");
  return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN;
}

/** The next bid has to beat the current one by this much. */
export const increment = (c: number) => (c < 10_000 ? 100 : c < 25_000 ? 250 : c < 50_000 ? 500 : c < 100_000 ? 1000 : c < 250_000 ? 2500 : c < 500_000 ? 5000 : 10_000);
/** Automatic bidding: the leader pays one step over the runner-up, never more than their own maximum. */
export function bidPrice(start: number, maxes: number[]) {
  const [a, b] = [...maxes].sort((x, y) => y - x);
  return a == null ? start : b == null ? start : Math.max(start, Math.min(a, b + increment(b)));
}

export const feeOn = (itemCents: number) => Math.round(itemCents * C.FEE_RATE);

/** GST/HST is charged when the seller is registered, and goes to the seller to remit.
 *  PST is charged and kept by the platform to remit, only once collectPst is switched on. */
export function taxOn(itemCents: number, shippingCents: number, province: string, sellerRegistered: boolean, collectPst: boolean) {
  const p = C.PROVINCES[province], base = itemCents + shippingCents;
  return { gst: sellerRegistered ? Math.round((base * p.gst) / 100) : 0, pst: collectPst ? Math.round((base * p.pst) / 100) : 0 };
}

function holidays(y: number) {
  const monday = (m: number, from: number) => { const d = new Date(Date.UTC(y, m, from)); return from + ((8 - d.getUTCDay()) % 7); };
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((8 * b + 13) / 25),
    h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const easter = Date.UTC(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
  const gf = new Date(easter - 2 * 864e5);
  return new Set([[0, 1], [gf.getUTCMonth(), gf.getUTCDate()], [4, monday(4, 18)], [6, 1], [8, monday(8, 1)], [9, monday(9, 8)], [11, 25], [11, 26]].map((x) => x.join("-")));
}
/** Same time of day, n working days later, by the Toronto calendar. */
export function addBusinessDays(from: Date, n: number) {
  const d = new Date(from);
  while (n > 0) {
    d.setTime(d.getTime() + 864e5);
    const [y, m, dd] = d.toLocaleDateString("en-CA", { timeZone: TZ }).split("-").map(Number);
    const wd = new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
    if (wd !== 0 && wd !== 6 && !holidays(y).has(`${m - 1}-${dd}`)) n--;
  }
  return d;
}

/** Deadlines land at the end of the day in Toronto, so "by Wednesday" means all of Wednesday. */
export function endOfDay(d: Date) {
  const hms = d.toLocaleTimeString("en-GB", { timeZone: TZ }).split(":").map(Number);
  return new Date(Math.floor(d.getTime() / 1000) * 1000 + (86399 - (hms[0] * 3600 + hms[1] * 60 + hms[2])) * 1000);
}

/** Contact details and off-site payment talk are how marketplace scams start. */
export function hideContact(s: string) {
  let hit = false;
  const cut = () => ((hit = true), "[hidden until payment]");
  const text = s
    .replace(/[\w.+-]+\s*(?:@|\(at\)|\[at\])\s*[\w-]+\s*(?:\.|\(dot\)|\[dot\])\s*[a-z]{2,}/gi, cut)
    .replace(/(?:https?:\/\/|www\.)\S+/gi, cut)
    .replace(/(?:\+?1[\s.-]?)?\(?\b[2-9]\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, cut)
    .replace(/\b(e-?transfers?|interac|whats\s?app|paypal|western union)\b/gi, cut);
  return { text, hit };
}

const PICKUP_ONLY = /\b(batter(y|ies)|propane|fuel tank|gas tank|fuel bladder|flares?|gasoline|butane|aerosol|epoxy|bottom paint|antifouling)\b/i;
const BANNED = /\b(expired flares?|fire extinguisher.*expired|expired.*fire extinguisher|used flares?|serial (number )?(removed|missing|ground off))\b/i;
export function itemRules(category: string, text: string) {
  const c = C.CATEGORIES.find((x) => x.id === category);
  return { banned: BANNED.test(text), pickupOnly: !!c?.pickupOnly || PICKUP_ONLY.test(text), serial: !!c?.serial };
}
