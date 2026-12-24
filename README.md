# Ebb

A Canadian marketplace for boat parts and gear. Buy now, make an offer or bid, with the money held until the buyer has checked the item. "Ebb" is a working name; change it in `lib/config.ts`.

## Try it on your computer
You need Node 22 and Postgres.

    cp .env.example .env.local
    npm install
    export $(grep -v '^#' .env.local | xargs)
    npm run db:reset && npm run db:seed
    npm run dev

Open http://localhost:3000. The dark bar at the bottom lets you be any sample person and skip days ahead. Payments, shipping and sign-in are stand-ins.

## Where things are
| | |
|---|---|
| `lib/config.ts` | Every business rule: fee, deadlines, provinces, categories, tax rates |
| `lib/server/engine.ts` | What happens to an order, start to finish. The clock is `tick()` |
| `lib/server/pay.ts`, `ship.ts` | Stripe and Shippo, each beside its demo stand-in |
| `supabase/migrations` | The database, including rules the app can't break |
| `app/actions.ts` | Everything a person can press |

## Checks
`npm test` (42 tests) runs the rules against a real Postgres database called `ebb_test`. It **erases that database** each time.
`npm run typecheck` checks types. `npm run walk` drives the demo site in a browser (needs Playwright).

Going live: see `LAUNCH.md`.
