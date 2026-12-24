import { notFound } from "next/navigation";
import { demoCard } from "@/app/actions";
import { DEMO } from "@/lib/server/mode";
export default async function Page({ params }: { params: Promise<{ id: string }> }) { if (!DEMO) notFound(); const { id } = await params;
  return <div className="narrow pt-10"><h1>Demo card</h1><p className="mt-3">In the real site, Stripe saves the card here. Nothing is charged now.</p><form action={demoCard} className="panel mt-6 grid gap-3"><input type="hidden" name="id" value={id} /><button name="go" value="ok" className="btn go">Save a working card</button><button name="go" value="bad" className="btn alt">Save a card that will be declined later</button><button name="go" value="back" className="btn alt">Go back</button></form></div>; }
