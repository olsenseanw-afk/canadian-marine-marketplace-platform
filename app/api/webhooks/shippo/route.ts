import { tracked } from "@/lib/server/engine";
import { sql } from "@/lib/server/db";
import { track } from "@/lib/server/ship";
export async function POST(req: Request) {
  const key = new URL(req.url).searchParams.get("key");
  if (!process.env.SHIPPO_WEBHOOK_KEY || key !== process.env.SHIPPO_WEBHOOK_KEY) return new Response("no", { status: 401 });
  const n = (await req.json().catch(() => null))?.data?.tracking_number;
  if (typeof n !== "string") return Response.json({ ok: true });
  const [r] = await sql<{ c: string }[]>`select carrier c from orders where tracking_number = ${n} union all select return_carrier from problems where return_tracking = ${n} limit 1`;
  if (r) await tracked(n, await track(r.c, n));
  return Response.json({ ok: true });
}
