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
    [dealer, "Plastimo binnacle compass, black, with pedestal guard", "electronics", "new", "compass", 420, 19, { serial_number: "SAMPLE-0001", brand: "Plastimo", sku: "DL-77", weight_g: 2100, length_cm: 36, width_cm: 28, height_cm: 14, description: "Display model, never been on the water. Card swings freely and there are no bubbles. Guard and mounting screws included." }],
    [gord, "Penn conventional trolling reel, right hand", "fishing", "used", "reel", 160, 74, { brand: "Penn", weight_g: 900, length_cm: 20, width_cm: 16, height_cm: 14, description: "Used for lake trout on Georgian Bay. Cleaned and greased last spring, and the drag is smooth. A few marks on the side plate, shown in the photo. No line on it." }],
    [dealer, "Spoon oars, varnished, yellow blades, set of 4", "deck", "new", "oars", 365, 96, { part_number: "OAR-4Y", fits: "Rowing dinghies 9 to 12 feet", ships: false, quantity: 4, stock: 4, description: "Last of a discontinued line. Price is for the set of four. The boat isn't included." }],
    [king, "MerCruiser stern drive with twin stainless props", "motors", "used", "drive", 3400, 9, { serial_number: "SAMPLE-0002", brand: "MerCruiser", ships: false, description: "Coming off this boat because we're repowering. Shifts well and doesn't leak. You can see it on the trailer before it's pulled." }],
    [gord, "Old fisherman anchor, about 90 lb", "anchoring", "used", "anchor", 50, 8, { format: "auction", start_cents: 5000, days: 10, offers_ok: false, ships: false, description: "Was here when we bought the cottage. Solid iron with surface rust. Bring a friend to lift it." }],
    [dealer, "Ring buoy, 24 inch, orange, with 50 ft of line", "safety", "new", "ring", 79, 27, { part_number: "RB-24", weight_g: 2500, length_cm: 62, width_cm: 62, height_cm: 14, quantity: 12, stock: 12, description: "Overstock from last season. Grab line fitted, throw line included." }],
    [king, "Wooden deadeye block with steel strap", "sailing", "used", "block", 40, 4, { format: "auction", start_cents: 4000, days: 7, offers_ok: false, weight_g: 1900, length_cm: 30, width_cm: 20, height_cm: 14, returns_ok: true, description: "Three hole, off a gaff rigged ketch. The wood is sound and was oiled every year." }],
    [dealer, "Dock line, 3 strand nylon, 1/2 inch, 25 ft", "anchoring", "new", "dockline", 34, 58, { part_number: "DL-1225", weight_g: 1100, length_cm: 30, width_cm: 25, height_cm: 10, quantity: 20, stock: 20, offers_ok: false, description: "Spliced eye at one end. Bought too many." }],
    [gord, "Used mooring chain, 3/8 inch, about 60 ft", "anchoring", "used", "chain", 45, 33, { ships: false, description: "Rusty but not thin. Good for a mooring or a dock." }],
    [king, "Mooring pendant with swivel snap", "anchoring", "used", "pendant", 28, 12, { weight_g: 700, length_cm: 25, width_cm: 20, height_cm: 8, description: "Braided line with a stainless swivel snap. About 6 feet." }],
    [king, "Champion spark plugs, pulled, lot of 3", "engine_parts", "used", "plugs", 20, 6, { brand: "Champion", weight_g: 250, length_cm: 15, width_cm: 10, height_cm: 6, offers_ok: false, description: "Kept as spares. Gapped and working when they came out." }],
  ];
  const ids: string[] = [];
  for (const [s, title, category, condition, pic, price, age, x] of gear) {
    const t = new Date(Date.now() - age * DAY - 3 * 36e5), g = parsePostal(s.postal)!, days = (x as { days?: number })?.days;
    const [{ id }] = await sql<{ id: string }[]>`insert into listings ${sql({ seller_id: s.id, status: "active", title, category, condition, photos: [`/samples/${pic}.jpg`], price_cents: price * 100, starts_at: t, ends_at: days ? new Date(+t + days * DAY) : null, city: s.city, province: "ON", lat: g.lat, lng: g.lng, created_at: t, ...x } as never)} returning id`; ids.push(id);
  }
  await sql`insert into offers (listing_id, buyer_id, price_cents, fulfilment, max_total_cents, payment_method_id, status, expires_at) values (${ids[2]}, ${wait.id}, 30000, 'pickup', 33900, 'demo_ok', 'waiting', now() + interval '40 hours')`;
  await sql`insert into offers (listing_id, buyer_id, kind, price_cents, fulfilment, max_total_cents, payment_method_id, status) values (${ids[4]}, ${wait.id}, 'bid', 9000, 'pickup', 9000, 'demo_ok', 'waiting')`;
  await sql`update listings set bids = 1 where id = ${ids[4]}`;
  await sql`insert into watches (profile_id, listing_id) values (${wait.id}, ${ids[2]}), (${maya.id}, ${ids[2]}), (${wait.id}, ${ids[1]})`;
  await sql`insert into questions (listing_id, asker_id, body, answer, answered_at) values (${ids[1]}, ${maya.id}, 'Does it come with the rod clamp?', 'Yes, clamp and both wing nuts are there.', now())`;
  await sql.end(); console.log("Sample data added.");
}
main();
