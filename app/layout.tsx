import type { Metadata, Viewport } from "next";
import { Libre_Franklin } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { NAME, TAGLINE } from "@/lib/config";
import { me } from "@/lib/server/auth";
import { sql } from "@/lib/server/db";
import { APP_URL, DEMO } from "@/lib/server/mode";
import { Suspense } from "react";
import { DemoBar } from "@/components/DemoBar";
import { Search } from "@/components/Search";
const body = Libre_Franklin({ subsets: ["latin"], variable: "--font-body" });
export const metadata: Metadata = { metadataBase: new URL(APP_URL), title: { default: `${NAME}: boat parts and gear in Canada`, template: `%s | ${NAME}` }, description: TAGLINE, ...(DEMO ? { robots: { index: false } } : {}) };
export const viewport: Viewport = { themeColor: "#ffd100" };

export default async function Layout({ children }: { children: React.ReactNode }) {
  const p = await me();
  const n = p ? (await sql<{ n: number }[]>`select count(*)::int n from notifications where profile_id = ${p.id} and read_at is null`)[0].n : 0;
  return (
    <html lang="en-CA" className={body.variable}><body className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:bg-white focus:p-3">Skip to content</a>
      <header className="bg-flag"><div className="wrap flex flex-wrap items-center gap-x-6 pb-3 sm:flex-nowrap sm:py-3">
        <Link href="/" className="inline-flex min-h-12 items-center text-[2rem] font-black leading-none tracking-[-.05em] text-ink no-underline">{NAME}</Link>
        <Suspense fallback={<div className="order-last h-12 w-full sm:order-none" />}><Search /></Suspense>
        <nav className="-mr-2 ml-auto flex items-center gap-x-1 whitespace-nowrap font-semibold [&_a]:inline-flex [&_a]:min-h-12 [&_a]:items-center [&_a]:px-2 [&_a]:text-ink [&_a]:no-underline hover:[&_a]:underline">
          <Link href="/sell" className="">Sell</Link>
          {p ? <><Link href="/orders" className="">Orders</Link><Link href="/account" className="" aria-label={n ? `Account, ${n} new` : "Account"}>Account{n > 0 && <span className="ml-1.5 grid h-6 min-w-6 place-items-center rounded-full bg-buoy px-1.5 text-sm font-bold text-white">{n > 99 ? "99+" : n}</span>}</Link></> : <Link href="/login" className="">Sign in</Link>}
        </nav></div></header>
      <main id="main" className="flex-1 pb-16">{children}</main>
      <footer className="border-t border-line text-base"><div className="wrap flex flex-wrap gap-x-6 gap-y-1 py-6 [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center">
        <Link href="/how">How it works</Link><Link href="/how#fees">Fees</Link><Link href="/how#protection">Your protection</Link><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link><Link href="/credits">Photo credits</Link>{p?.is_admin && <Link href="/admin">Staff</Link>}
        <span className="hint ml-auto self-center">Prices in Canadian dollars</span></div></footer>
      {DEMO && <DemoBar id={p?.id} />}
    </body></html>
  );
}
