// Fills a LOCAL database with sample people and gear, for the demo.
import postgres from "postgres";
import { parsePostal } from "../lib/geo";
const url = process.env.DATABASE_URL!;
if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error("The sample data is only for a local database");
const sql = postgres(url, { max: 1 }), DAY = 864e5;
async function person(n: string, city: string, postal: string, x: object = {}) {
  const [{ id }] = await sql<{ id: string }[]>`insert into auth.users (email) values (${n.split(" ")[0].toLowerCase() + "@example.com"}) returning id`;
  await sql`insert into profiles ${sql({ id, email: n.split(" ")[0].toLowerCase() + "@example.com", display_name: n, line1: "12 Harbour St", city, province: "ON", postal_code: postal, phone: "705-555-0142", ...x } as never)}`; return { id, city, postal };
}
const ready = (n: string) => ({ stripe_account_id: "demo_" + n, payouts_ready: true });
async function main() {
  const maya = await person("Maya Chen", "Toronto", "M5V 2T6");
  const gord = await person("Gord Ellis", "Midland", "L4R 4K8", ready("gord"));
  const dealer = await person("Priya Nair", "Collingwood", "L9Y 3Z2", { ...ready("dealer"), kind: "dealer", business_name: "Sample Marine Supply", gst_number: "123456789RT0001" });
  const king = await person("Lou Martin", "Kingston", "K7L 2Z1", ready("lou"));
  const wait = await person("Dev Osei", "Barrie", "L4N 1A1");
  await person("Sam Staff", "Toronto", "M5V 2T6", { is_admin: true });
  type G = [typeof gord, string, string, string, string, number, number, object?];
  const gear: G[] = [
    [dealer, "Chartplotter, 9 inch, with mount and cable", "electronics", "new", "plotter", 899, 19, { serial_number: "SAMPLE-0001", brand: "Sample", sku: "DL-77", weight_g: 2100, length_cm: 36, width_cm: 28, height_cm: 14, description: "New in the box, two model years old. Includes the bail mount, power cable and sun cover. Transducer is not included." }],
    [gord, "Self-tailing winch, size 40", "deck", "used", "winch", 560, 74, { weight_g: 6800, length_cm: 30, width_cm: 30, height_cm: 26, description: "Came off my 34 foot sloop when I went electric. Stripped, cleaned and greased last spring. Both speeds work. Some wear on the drum, shown in the photo. Handle included." }],
    [dealer, "Stainless propeller, 14 3/4 x 19, 3 blade", "props", "new", "prop", 365, 96, { part_number: "SP-14819", fits: "15 spline, 115 to 150 hp", weight_g: 5200, length_cm: 42, width_cm: 42, height_cm: 20, quantity: 4, stock: 4, description: "Old stock, never mounted. Hub kit is sold separately." }],
    [king, "9.9 hp outboard, long shaft, 4 stroke", "motors", "used", "outboard", 1650, 9, { serial_number: "SAMPLE-0002", ships: false, description: "Kicker off a fishing boat. Starts second pull. New impeller last season. Come and see it run in a barrel." }],
    [gord, "Fisherman anchor, 35 lb, galvanized", "anchoring", "used", "anchor", 50, 8, { format: "auction", start_cents: 5000, days: 10, offers_ok: false, ships: false, description: "Solid old anchor. Surface rust on one fluke." }],
    [dealer, "Bilge pump, 2000 gph, 12 volt", "electrical", "new", "pump", 79, 27, { part_number: "BP-2000", weight_g: 1300, length_cm: 20, width_cm: 16, height_cm: 16, quantity: 12, stock: 12, description: "Discontinued box design, same pump. Fits 1 1/8 inch hose." }],
    [king, "Pair of fenders, 8 x 27, with lines", "anchoring", "like_new", "fender", 40, 4, { format: "auction", start_cents: 4000, days: 7, offers_ok: false, weight_g: 3200, length_cm: 72, width_cm: 44, height_cm: 22, returns_ok: true, description: "Used one season. They hold air." }],
    [dealer, "Double braid line, 1/2 inch, 200 ft", "sailing", "new", "rope", 150, 58, { weight_g: 6100, length_cm: 40, width_cm: 40, height_cm: 25, quantity: 3, stock: 3, description: "Full spools. White with red fleck." }],
  ];
  const ids: string[] = [];
  for (const [s, title, category, condition, pic, price, age, x] of gear) {
    const t = new Date(Date.now() - age * DAY - 3 * 36e5), g = parsePostal(s.postal)!, days = (x as { days?: number })?.days;
    const [{ id }] = await sql<{ id: string }[]>`insert into listings ${sql({ seller_id: s.id, status: "active", title, category, condition, photos: [`/samples/${pic}.svg`], price_cents: price * 100, starts_at: t, ends_at: days ? new Date(+t + days * DAY) : null, city: s.city, province: "ON", lat: g.lat, lng: g.lng, created_at: t, ...x } as never)} returning id`; ids.push(id);
  }
  await sql`insert into offers (listing_id, buyer_id, price_cents, fulfilment, max_total_cents, payment_method_id, status, expires_at) values (${ids[2]}, ${wait.id}, 30000, 'pickup', 33900, 'demo_ok', 'waiting', now() + interval '40 hours')`;
  await sql`insert into offers (listing_id, buyer_id, kind, price_cents, fulfilment, max_total_cents, payment_method_id, status) values (${ids[4]}, ${wait.id}, 'bid', 9000, 'pickup', 9000, 'demo_ok', 'waiting')`;
  await sql`update listings set bids = 1 where id = ${ids[4]}`;
  await sql`insert into watches (profile_id, listing_id) values (${wait.id}, ${ids[2]}), (${maya.id}, ${ids[2]}), (${wait.id}, ${ids[1]})`;
  await sql`insert into questions (listing_id, asker_id, body, answer, answered_at) values (${ids[1]}, ${maya.id}, 'Is the handle the locking kind?', 'Yes, it locks. It''s the 10 inch one.', now())`;
  await sql.end(); console.log("Sample data added.");
}
main();
