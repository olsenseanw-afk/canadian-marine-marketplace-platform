import { notFound } from "next/navigation";
import { demoOnboard } from "@/app/actions";
import { DEMO } from "@/lib/server/mode";
export default function Page() { if (!DEMO) notFound(); return <div className="narrow pt-10"><h1>Demo payout setup</h1><p className="mt-3">In the real site, Stripe checks ID and bank details here.</p><form action={demoOnboard} className="mt-6"><button className="btn go">Finish setup</button></form></div>; }
