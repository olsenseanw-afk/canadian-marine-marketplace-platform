import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { limit, me } from "@/lib/server/auth";
import { DEMO, Oops } from "@/lib/server/mode";
const kind = (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? ["jpg", "image/jpeg"] : b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" ? ["png", "image/png"] : b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" ? ["webp", "image/webp"] : null;
const no = (error: string, status = 400) => Response.json({ error }, { status });
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin || new URL(origin).host !== req.headers.get("host")) return no("Bad request.", 403);
  const p = await me();
  if (!p) return no("Please sign in again.", 401);
  try { await limit(p.id, "upload", 300, 864e5); } catch (e) { if (e instanceof Oops) return no(e.message, 429); throw e; }
  if (Number(req.headers.get("content-length") ?? 0) > 4_194_304) return no("That photo is too large.");
  const b = Buffer.from(await req.arrayBuffer()), k = kind(b);
  if (!k || b.length > 4_194_304) return no("Please use a JPEG, PNG or WebP photo under 4 MB.");
  const name = `${p.id}/${randomUUID()}.${k[0]}`;
  if (DEMO) { await mkdir(`public/uploads/${p.id}`, { recursive: true }); await writeFile(`public/uploads/${name}`, b); return Response.json({ url: `/api/upload?f=${name}` }); }
  const s = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const { error } = await s.storage.from("photos").upload(name, b, { contentType: k[1], cacheControl: "31536000" });
  if (error) { console.error("upload", error); return no("The photo didn't upload. Please try again.", 502); }
  return Response.json({ url: s.storage.from("photos").getPublicUrl(name).data.publicUrl });
}
/** Demo only: serves local uploads. In production, photos come from Supabase. */
export async function GET(req: Request) {
  const f = new URL(req.url).searchParams.get("f") ?? "";
  if (!DEMO || !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(f)) return new Response("Not found", { status: 404 });
  const { readFile } = await import("node:fs/promises");
  const b = await readFile(`public/uploads/${f}`).catch(() => null);
  return b ? new Response(new Uint8Array(b), { headers: { "Content-Type": kind(b)![1] } }) : new Response("Not found", { status: 404 });
}
