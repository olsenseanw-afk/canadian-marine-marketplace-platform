import { demoAs, demoSkip } from "@/app/actions";
import { sql } from "@/lib/server/db";
import { now } from "@/lib/server/clock";
import { dayTime } from "@/lib/domain";
export async function DemoBar({ id }: { id?: string }) {
  const ps = await sql<{ id: string; n: string }[]>`select id, coalesce(business_name, display_name) || case when is_admin then ' (staff)' when kind = 'dealer' then ' (dealer)' else '' end n from profiles where display_name <> '' order by created_at limit 20`;
  return (
    <div className="noprint bg-ink text-white [&_button]:min-h-11 [&_button]:cursor-pointer [&_button]:rounded-lg [&_button]:bg-white [&_button]:px-3 [&_button]:font-bold [&_button]:text-ink"><div className="wrap flex flex-wrap items-center gap-3 py-3">
      <span className="text-base">Demo with sample data. No real money. It is {dayTime(now())}.</span>
      <form action={demoAs} className="flex items-center gap-2"><select name="id" aria-label="Person" key={id} defaultValue={id} className="!mt-0 !w-auto !min-h-11 max-w-56">{ps.map((p) => <option key={p.id} value={p.id}>{p.n}</option>)}</select><button>Be them</button></form>
      <form action={demoSkip} className="flex gap-2"><button name="days" value="1">Skip 1 day</button><button name="days" value="3">Skip 3 days</button></form>
    </div></div>
  );
}
