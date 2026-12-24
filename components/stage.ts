import type { Order, Problem } from "@/lib/server/types";
/** One plain sentence for where an order stands, and whether this person has to do something. */
export function stage(o: Order, who: string, ps: Problem["status"] | null): { title: string; act: boolean } {
  const buyer = who === o.buyer_id, t = (title: string, act = false) => ({ title, act });
  switch (o.status) {
    case "pending_payment": return buyer ? t("Finish paying to keep it", true) : t("Waiting for payment");
    case "paid": return o.fulfilment === "pickup" ? (o.pickup_at ? t("Pickup is set") : t("Agree a pickup time", true)) : buyer ? t("The seller is getting it ready") : o.label_url ? t("Drop it off with the carrier", true) : t("Print the label and ship it", true);
    case "shipped": return t("On its way");
    case "delivered": return buyer ? t("Check it over", true) : t("Delivered. You’re paid soon");
    case "completed": return buyer ? t("All done") : t("You’ve been paid");
    case "cancelled": return t("Cancelled");
    case "refunded": return buyer ? t("Refunded") : t("Cancelled and refunded");
    case "problem": switch (ps) {
      case "waiting_seller": return buyer ? t("Waiting for the seller to answer") : t("Answer the buyer’s problem", true);
      case "partial_offered": return buyer ? t("Answer the seller’s offer", true) : t("Waiting for the buyer to answer");
      case "return_approved": return buyer ? t("Send it back", true) : t("The buyer is sending it back");
      case "return_shipped": return t("The return is on its way");
      case "return_received": return buyer ? t("The seller is checking the return") : t("Check the return", true);
      default: return t("We’re deciding");
    }
  }
}
