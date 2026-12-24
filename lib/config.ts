// Every business decision that someone may want to change lives here.
export const NAME = "Ebb";
export const TAGLINE = "Boat parts and gear, bought and sold in Canada.";

export const FEE_RATE = 0.08;                    // of the item price; includes card processing
export const MIN_PRICE = 2000;                   // $20: below this the fee doesn't cover card costs
export const MAX_PRICE = 1_500_000;              // $15,000
export const AUCTION_DAYS = [3, 7, 10] as const;
export const OFFER_HOURS = 48;                   // to accept, counter or decline
export const STALE_DAYS = 60;                    // when we suggest a seller lowers a price

export const HOLD_MINUTES = 31;                  // Stripe Checkout can't expire sooner than 30
export const FAILED_CARD_HOURS = 24;                // to pay another way after a win or an accepted offer
export const SHIP_BUSINESS_DAYS = 3;
export const PICKUP_DAYS = 10;
export const INSPECT_DAYS = 3;
export const SELLER_REPLY_DAYS = 3;
export const RETURN_SHIP_DAYS = 7;
export const RETURN_CHECK_DAYS = 2;
export const NOT_ARRIVED_AFTER_DAYS = 10;
export const BUYER_CANCEL_MINUTES = 60;
export const NO_SHOW_RATE = 0.05;
export const NO_SHOW_MAX = 2500;
export const STRIKES_TO_SUSPEND = 3;             // in 90 days
export const INSURE_OVER = 10_000;               // $100
export const SIGNATURE_OVER = 50_000;            // $500
export const MAX_SHIP_GRAMS = 30_000;

// Launch: sellers in Ontario, buyers everywhere except Quebec until the site is in French.
export const SELLER_PROVINCES = ["ON"];
export const BUYER_PROVINCES = ["AB","BC","MB","NB","NL","NS","NT","NU","ON","PE","SK","YT"];

export const PROVINCES: Record<string, { name: string; gst: number; pst: number }> = {
  AB: { name: "Alberta", gst: 5, pst: 0 }, BC: { name: "British Columbia", gst: 5, pst: 7 },
  MB: { name: "Manitoba", gst: 5, pst: 7 }, NB: { name: "New Brunswick", gst: 15, pst: 0 },
  NL: { name: "Newfoundland and Labrador", gst: 15, pst: 0 }, NS: { name: "Nova Scotia", gst: 14, pst: 0 },
  NT: { name: "Northwest Territories", gst: 5, pst: 0 }, NU: { name: "Nunavut", gst: 5, pst: 0 },
  ON: { name: "Ontario", gst: 13, pst: 0 }, PE: { name: "Prince Edward Island", gst: 15, pst: 0 },
  QC: { name: "Quebec", gst: 5, pst: 9.975 }, SK: { name: "Saskatchewan", gst: 5, pst: 6 },
  YT: { name: "Yukon", gst: 5, pst: 0 },
};

export const CATEGORIES = [
  { id: "motors", name: "Small motors", serial: true, pickupOnly: true },
  { id: "engine_parts", name: "Engine parts", serial: false, pickupOnly: false },
  { id: "props", name: "Propellers", serial: false, pickupOnly: false },
  { id: "electronics", name: "Electronics", serial: true, pickupOnly: false },
  { id: "electrical", name: "Electrical and pumps", serial: false, pickupOnly: false },
  { id: "deck", name: "Deck hardware", serial: false, pickupOnly: false },
  { id: "anchoring", name: "Anchors and docking", serial: false, pickupOnly: false },
  { id: "sailing", name: "Sails and rigging", serial: false, pickupOnly: false },
  { id: "safety", name: "Safety gear", serial: false, pickupOnly: false },
  { id: "fishing", name: "Fishing gear", serial: false, pickupOnly: false },
  { id: "trailer", name: "Trailer parts", serial: false, pickupOnly: false },
  { id: "comfort", name: "Seats, covers and galley", serial: false, pickupOnly: false },
  { id: "batteries_fuel", name: "Batteries and fuel systems", serial: false, pickupOnly: true },
];
export const CONDITIONS: Record<string, string> = { new: "New", like_new: "Like new", used: "Used, works", for_parts: "For parts, not working" };
export const REASONS: Record<string, string> = {
  not_arrived: "It never arrived", damaged: "It arrived damaged", not_as_described: "It isn't as described",
  wrong_item: "It's the wrong item", changed_mind: "I changed my mind",
};
