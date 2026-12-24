import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
// Keeps the Supabase sign-in fresh. Pages and actions do their own permission checks.
export async function proxy(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || !req.cookies.getAll().some((c) => c.name.startsWith("sb-"))) return res;
  const s = createServerClient(url, key, { cookies: { getAll: () => req.cookies.getAll(), setAll: (all) => {
    all.forEach((c) => req.cookies.set(c.name, c.value)); res = NextResponse.next({ request: req }); all.forEach((c) => res.cookies.set(c.name, c.value, c.options));
  } } });
  await s.auth.getUser();
  return res;
}
export const config = { matcher: ["/((?!_next|api|samples|uploads|.*\\.(?:svg|png|jpg|ico|webp)$).*)"] };
