import type { Metadata } from "next";
import { INSPECT_DAYS, NAME, NO_SHOW_MAX, NO_SHOW_RATE, OFFER_HOURS, SHIP_BUSINESS_DAYS } from "@/lib/config";
import { money } from "@/lib/domain";
export const metadata: Metadata = { title: "Terms" };
const parts: [string, string][] = [
  ["Who sells", `${NAME} is a marketplace. The contract of sale is between the buyer and the seller. We take payment, hold it, and pay the seller under these rules.`],
  ["Offers", `When you make an offer and add a card, you agree to buy at that price plus the delivery and tax shown if the seller accepts within ${OFFER_HOURS} hours. You can take it back until then. A counter-offer is a sale only if you accept it.`],
  ["Auctions", "A bid is a promise to buy and can’t be taken back. We bid for you up to your maximum. When time runs out the highest bidder buys at the current price, plus the delivery and tax shown, and their card is charged."],
  ["Shipping", `Sellers have ${SHIP_BUSINESS_DAYS} business days to ship. If the carrier has not scanned the parcel by then, the order can be cancelled and refunded. Sellers pay any extra a carrier charges for a wrong size or weight.`],
  ["Pickup", `The seller is paid when the buyer gives them the code. After that the sale is final. If a buyer misses two agreed pickups, ${NO_SHOW_RATE * 100}% of the price, up to ${money(NO_SHOW_MAX)}, is paid to the seller and the rest is refunded.`],
  ["Problems and returns", `Buyers have ${INSPECT_DAYS} days after delivery to report a problem. If an item was damaged, wrong or not as described, the seller pays shipping both ways. We decide when the two sides cannot agree. This does not take away any right you have by law.`],
  ["Bank disputes", "If a buyer disputes a payment with their bank, we hold or take back the seller’s money until the bank decides. If the bank sides with the buyer, the seller owes the amount, and we can keep it from later sales."],
  ["What you can’t sell", "Stolen goods, items with missing serial numbers, expired safety gear, recalled products, or anything illegal. Motors, batteries, fuel parts, flares and paints are pickup only."],
  ["Failed sales", "Three sales that fail because of the seller in 90 days pause that account."],
];
export default function Page() { return <div className="narrow pt-10"><h1>Terms</h1><p className="panel mt-4"><strong>Draft.</strong> A lawyer needs to review this before {NAME} opens.</p>{parts.map(([h, t]) => <section key={h} className="mt-8"><h2>{h}</h2><p className="mt-2">{t}</p></section>)}<p className="hint mt-8">Questions? {process.env.SUPPORT_EMAIL ?? "Contact details go here before launch."}</p></div>; }
