import "server-only";
/** Demo mode swaps Stripe, Shippo and sign-in for stand-ins. It can never switch on in a Vercel deployment or beside real keys. */
export const DEMO = process.env.DEMO_MODE === "1" && !process.env.VERCEL && !process.env.STRIPE_SECRET_KEY && !process.env.NEXT_PUBLIC_SUPABASE_URL;
export const APP_URL = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
export class Oops extends Error {}                // a message meant for the person using the site
