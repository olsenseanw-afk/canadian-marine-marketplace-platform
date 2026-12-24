import "server-only";
import { INSURE_OVER, SIGNATURE_OVER } from "../config";
import { km, parsePostal } from "../geo";
import { DEMO, Oops } from "./mode";
import type { Address } from "./types";

export type Parcel = { weight_g: number; length_cm: number; width_cm: number; height_cm: number };
export type Rate = { service: string; name: string; cents: number; days: number | null; ref: string };
export type Label = { ref: string; url: string; cents: number; carrier: string; tracking: string; trackingUrl: string | null };
export type Track = "waiting" | "moving" | "delivered" | "failed";

const KEY = () => process.env.SHIPPO_API_KEY;
async function call(path: string, body?: unknown) {
  if (!KEY()) throw new Oops("Shipping isn't switched on yet. Local pickup still works.");
  const r = await fetch(`https://api.goshippo.com${path}`, {
    method: body ? "POST" : "GET", signal: AbortSignal.timeout(20_000), cache: "no-store",
    headers: { Authorization: `ShippoToken ${KEY()}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`Shippo ${path} ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.json();
}
const addr = (a: Address) => ({ name: a.name, phone: a.phone, street1: a.line1, street2: a.line2 ?? "", city: a.city, state: a.province, zip: a.postal, country: "CA" });

/** Cheapest first, plus the fastest if it is a different one. Two choices, not eleven. */
export async function rates(from: Address, to: Address, p: Parcel, valueCents: number): Promise<Rate[]> {
  if (DEMO) {
    const a = parsePostal(from.postal), b = parsePostal(to.postal);
    const d = a?.lat && b?.lat ? km(a as never, b as never) : 1000;
    const vol = Math.max(p.weight_g / 1000, (p.length_cm * p.width_cm * p.height_cm) / 5000);
    const c = Math.round(1150 + vol * 95 + d * 0.55);
    return [{ service: "demo_regular", name: "Regular", cents: c, days: 2 + Math.ceil(d / 900), ref: "demo_regular" }, { service: "demo_fast", name: "Fast", cents: Math.round(c * 1.75), days: 1 + Math.ceil(d / 2500), ref: "demo_fast" }];
  }
  const extra: Record<string, unknown> = {};
  if (valueCents > INSURE_OVER) extra.insurance = { amount: (valueCents / 100).toFixed(2), currency: "CAD", content: "Boat parts" };
  if (valueCents >= SIGNATURE_OVER) extra.signature_confirmation = "STANDARD";
  const s = await call("/shipments/", {
    address_from: addr(from), address_to: addr(to), async: false, extra,
    parcels: [{ weight: String(p.weight_g / 1000), mass_unit: "kg", length: String(p.length_cm), width: String(p.width_cm), height: String(p.height_cm), distance_unit: "cm" }],
  });
  const all: Rate[] = (s.rates ?? [])
    .map((r: Record<string, any>) => {
      const cad = r.currency === "CAD" ? r.amount : r.currency_local === "CAD" ? r.amount_local : null;
      return cad && { service: r.servicelevel?.token, name: `${r.provider} ${r.servicelevel?.name}`, days: r.estimated_days ?? null, ref: r.object_id, cents: Math.round(Number(cad) * 100) + Math.round(Number(r.included_insurance_price ?? 0) * 100) };
    })
    .filter(Boolean).sort((a: Rate, b: Rate) => a.cents - b.cents);
  if (!all.length) return [];
  const fast = [...all].sort((a, b) => (a.days ?? 99) - (b.days ?? 99) || a.cents - b.cents)[0];
  return fast.ref === all[0].ref || (fast.days ?? 99) >= (all[0].days ?? 99) ? [all[0]] : [all[0], fast];
}

export async function buyLabel(from: Address, to: Address, p: Parcel, valueCents: number, service: string | null): Promise<Label> {
  const options = await rates(from, to, p, valueCents);
  const rate = options.find((r) => r.service === service) ?? options[0];
  if (!rate) throw new Oops("No carrier can take this parcel. Check the size and weight.");
  if (DEMO) {
    const t = "DEMO" + Math.random().toString().slice(2, 14);
    return { ref: `demo_label_${t}`, url: `/demo/label/${t}`, cents: rate.cents, carrier: "Demo Post", tracking: t, trackingUrl: null };
  }
  const t = await call("/transactions/", { rate: rate.ref, label_file_type: "PDF_4x6", async: false });
  if (t.status !== "SUCCESS") throw new Oops(`The carrier refused the label: ${t.messages?.[0]?.text ?? "unknown reason"}`);
  const carrier = (typeof t.rate === "object" ? t.rate.provider : rate.name.split(" ")[0]) as string;
  const token = { "Canada Post": "canada_post", UPS: "ups", Purolator: "purolator", FedEx: "fedex" }[rate.name.match(/^(Canada Post|UPS|Purolator|FedEx)/)?.[1] ?? carrier] ?? carrier.toLowerCase().replace(/ /g, "_");
  return { ref: t.object_id, url: t.label_url, cents: rate.cents, carrier: token, tracking: t.tracking_number, trackingUrl: t.tracking_url_provider ?? null };
}

export async function voidLabel(ref: string) {
  if (DEMO) return "demo_void";
  return (await call("/refunds/", { transaction: ref, async: false })).object_id as string;
}

/** Webhook bodies are only a nudge: the answer always comes from Shippo itself. */
export async function track(carrier: string, number: string): Promise<Track> {
  if (DEMO) return "waiting";
  const t = await call(`/tracks/${encodeURIComponent(carrier)}/${encodeURIComponent(number)}`);
  const s = t.tracking_status?.status as string | undefined;
  return s === "DELIVERED" ? "delivered" : s === "TRANSIT" ? "moving" : s === "RETURNED" || s === "FAILURE" ? "failed" : "waiting";
}
