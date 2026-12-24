# Going live

Do all of this in **test mode** first, buy something from yourself, then repeat with live keys.

1. **Supabase.** Create a project in the Canada (Central) region. Run both files in `supabase/migrations`, in order, in the SQL editor. Under Authentication, set the site URL, add `https://yourdomain.ca/auth/callback` as a redirect, connect your own email sender (the built-in one is only for testing), and put `{{ .Token }}` in the Magic Link **and** Confirm signup emails so people get a code.
2. **Stripe.** Create a Canadian account and turn on Connect (marketplace; platform pays fees and covers losses). **Set your own payouts to manual**: buyers' held money sits in your balance.
   Add two webhooks, both to `https://yourdomain.ca/api/webhooks/stripe`:
   - your account: `checkout.session.completed`, `payment_intent.succeeded`, `charge.dispute.created`, `charge.dispute.closed`
   - connected accounts: `account.updated`
3. **Shippo.** Turn on Canada Post and UPS. Add a tracking webhook (`track_updated`) to `https://yourdomain.ca/api/webhooks/shippo?key=YOUR_SHIPPO_WEBHOOK_KEY`.
4. **Resend.** Verify your domain so emails arrive.
5. **Vercel.** Import the repository and add the settings from `.env.example`. You need the Pro plan: the clock runs every 5 minutes, and the free plan is for non-commercial use.
6. **Make yourself staff.** Sign in once, then in Supabase: `update profiles set is_admin = true where email = 'you@yourdomain.ca';`
7. Run `npm run check:launch`.

## Confirm before real money moves
- **Stripe, in writing:** how long you may hold funds in Canada, and that this model (hold until the buyer has checked) is approved. The longest normal hold here is a few weeks, and a dispute can take longer.
- **Accountant:** GST/HST on sales by sellers who aren't registered, provincial sales tax as a marketplace (`COLLECT_PST` is off), GST/HST on your own 8% fee, and tax on shipping. The rates in `lib/config.ts` need checking too.
- **Lawyer:** the draft terms and privacy pages, consumer protection by province, and Quebec before opening there.
- **Shippo:** that a marketplace may buy labels for its sellers on Shippo's Canada Post account, what insurance costs and excludes (used goods especially), and how later weight corrections are billed.
- **A cash reserve** for bank disputes you can't recover from a seller.

## Not built yet
Boats and trailers with deposits, French, freight, Excel upload (CSV works), automatic insurance claims, and automatic billing of carrier weight corrections (staff add them by hand).
