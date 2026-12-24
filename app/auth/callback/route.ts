import { NextResponse } from "next/server";
import { safeNext, supabase } from "@/lib/server/auth";
import { APP_URL } from "@/lib/server/mode";
export async function GET(req: Request) {
  const u = new URL(req.url).searchParams, code = u.get("code");
  const ok = code && !(await (await supabase()).auth.exchangeCodeForSession(code)).error;
  return NextResponse.redirect(APP_URL + (ok ? safeNext(u.get("next")) : "/login"));
}
