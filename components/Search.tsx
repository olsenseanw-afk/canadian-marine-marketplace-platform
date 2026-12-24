"use client";
import { useSearchParams } from "next/navigation";
export function Search() {
  const q = useSearchParams().get("q") ?? "";
  return <form action="/" role="search" className="order-last flex w-full sm:order-none"><input key={q} name="q" type="search" defaultValue={q} aria-label="Search for a part or item" placeholder="Part number, brand or item" className="!mt-0 !rounded-r-none !border-ink !border-r-0" /><button className="btn go !rounded-l-none">Search</button></form>;
}
