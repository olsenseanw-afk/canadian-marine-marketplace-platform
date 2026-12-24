import type { Metadata } from "next";
import { NAME } from "@/lib/config";
export const metadata: Metadata = { title: "Privacy" };
const parts: [string, string][] = [
  ["What we keep", "Your email, name, address, phone number, listings, orders and messages. We keep serial numbers to help stop stolen gear."],
  ["What we never see", "Your card number, ID and bank details. Stripe collects and holds those."],
  ["Who else sees it", "Your buyer or seller sees what they need to ship or meet, only after payment. Carriers and Shippo get shipping details. Supabase stores our data and Vercel runs the site. Some of these companies store data outside Canada."],
  ["Photos", "We remove the location that phones hide in photos before they are uploaded."],
  ["Tracking", "We use one cookie to keep you signed in. There are no ads and no ad tracking."],
  ["Your choices", "You can ask for a copy of your information, correct it, or ask us to delete it. We have to keep records of sales for tax purposes."],
];
export default function Page() { return <div className="narrow pt-10"><h1>Privacy</h1><p className="panel mt-4"><strong>Draft.</strong> A lawyer needs to review this before {NAME} opens.</p>{parts.map(([h, t]) => <section key={h} className="mt-8"><h2>{h}</h2><p className="mt-2">{t}</p></section>)}<p className="hint mt-8">Questions? {process.env.SUPPORT_EMAIL ?? "Contact details go here before launch."}</p></div>; }
