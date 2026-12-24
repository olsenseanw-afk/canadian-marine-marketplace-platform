import { notFound } from "next/navigation";
import { demoPay } from "@/app/actions";
import { money } from "@/lib/domain";
import { mustMe } from "@/lib/server/auth";
import { sql } from "@/lib/server/db";
import { DEMO } from "@/lib/server/mode";
import type { Order } from "@/lib/server/types";
export default async function Page({ params }: { params: Promise<{ id: string }> }) { if (!DEMO) notFound(); const { id } = await params, p = await mustMe("/orders"); const [o] = await sql<Order[]>`select * from orders where id = ${id} and buyer_id = ${p.id}`; if (!o) notFound();
  return <div className="narrow pt-10"><h1>Demo payment</h1><p className="mt-3">In the real site, this is Stripe’s secure card page. Nothing is charged here.</p><form action={demoPay} className="panel mt-6 grid gap-3"><p className="font-head text-3xl font-bold">{money(o.total_cents)}</p><input type="hidden" name="id" value={id} /><button name="go" value="pay" className="btn go">Pay with a demo card</button><button name="go" value="back" className="btn alt">Leave without paying</button></form></div>; }
