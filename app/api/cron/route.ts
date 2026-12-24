import { timingSafeEqual } from "node:crypto";
import { tick } from "@/lib/server/engine";
export const dynamic = "force-dynamic"; export const maxDuration = 60;
export async function GET(req: Request) {
  const want = Buffer.from(`Bearer ${process.env.CRON_SECRET ?? ""}`), got = Buffer.from(req.headers.get("authorization") ?? "");
  if (!process.env.CRON_SECRET || want.length !== got.length || !timingSafeEqual(want, got)) return new Response("no", { status: 401 });
  await tick();
  return Response.json({ ok: true });
}
