import type { Metadata } from "next";
import { Import } from "@/components/Import";
import { mustMe } from "@/lib/server/auth";
export const metadata: Metadata = { title: "Upload a stock list" };
export default async function Page() { await mustMe("/sell/import"); return <div className="narrow pt-8"><h1>Upload a stock list</h1><p className="mt-3">Export your old stock as a CSV file from your parts system, or choose Save as, CSV in Excel. We’ll work out the columns.</p><Import /></div>; }
