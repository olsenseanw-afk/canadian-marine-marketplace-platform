// Run before opening to the public: npm run check:launch. Reads settings and reports; changes nothing.
import postgres from "postgres";
import Stripe from "stripe";
const e = process.env; let bad = 0;
const say = (ok: boolean, good: string, fix: string) => { if (!ok) bad++; console.log(`${ok ? "  ok  " : " FIX  "}${ok ? good : fix}`); };
async function main() {
  say(!e.DEMO_MODE, "Demo mode is off", "Remove DEMO_MODE");
  for (const k of ["DATABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_CONNECT_WEBHOOK_SECRET", "SHIPPO_API_KEY", "SHIPPO_WEBHOOK_KEY", "CRON_SECRET", "RESEND_API_KEY", "EMAIL_FROM", "SUPPORT_EMAIL", "APP_URL"]) say(!!e[k], `${k} is set`, `${k} is missing`);
  say(!!e.APP_URL?.startsWith("https://"), "APP_URL is https", "APP_URL must start with https://");
  if (e.DATABASE_URL) { const sql = postgres(e.DATABASE_URL, { prepare: false, max: 1 });
    try { const open = await sql`select relname from pg_class c join pg_namespace n on n.oid = relnamespace where nspname = 'public' and relkind = 'r' and not relrowsecurity`; say(!open.length, "Every table is closed to the public API", `Row level security is off on: ${open.map((r) => r.relname)}`);
      const [{ n }] = await sql`select count(*)::int n from public.profiles where is_admin`; say(n > 0, "There's a staff account", "No staff account. See LAUNCH.md, step 6"); } catch (x) { say(false, "", `Database: ${(x as Error).message}`); }
    await sql.end(); }
  if (e.STRIPE_SECRET_KEY) try { const s = new Stripe(e.STRIPE_SECRET_KEY), b = await s.balance.retrieve(); say(true, `Stripe answers (${b.livemode ? "LIVE money" : "test mode"})`, "");
    const a = await s.accounts.retrieveCurrent(); say(a.settings?.payouts?.schedule?.interval === "manual", "Your own Stripe payouts are manual", "Set your own Stripe payouts to manual. Otherwise buyers' held money is swept to your bank before sellers are paid"); say(a.country === "CA", "The Stripe account is Canadian", "The Stripe account isn't Canadian"); } catch (x) { say(false, "", `Stripe: ${(x as Error).message}`); }
  if (e.SHIPPO_API_KEY) { const r = await fetch("https://api.goshippo.com/carrier_accounts?results=50", { headers: { Authorization: `ShippoToken ${e.SHIPPO_API_KEY}` } }).catch(() => null); say(!!r?.ok, "Shippo answers", "Shippo didn't accept the key"); }
  console.log(bad ? `\n${bad} to fix.` : "\nSettings are ready."); process.exit(bad ? 1 : 0);
}
main();
