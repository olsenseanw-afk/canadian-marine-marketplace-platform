"use client";
import { createContext, startTransition, useActionState, useContext, type ReactNode } from "react";
import type { State } from "@/app/actions";
const Busy = createContext(false);
/** A form that keeps what you typed when something's wrong, and says so beside the button. */
export function Form({ action, children, className, sure }: { action: (s: State, f: FormData) => Promise<State>; children: ReactNode; className?: string; sure?: string }) {
  const [s, run, busy] = useActionState(action, null);
  return (
    <form action={run} className={className} onSubmit={(e) => {
      e.preventDefault();
      if (busy || (sure && !confirm(sure))) return;
      const el = e.currentTarget, f = new FormData(el, (e.nativeEvent as SubmitEvent).submitter);
      startTransition(() => run(f));
    }}>
      <Busy value={busy}>{children}</Busy>
      <Said s={s} />
    </form>
  );
}
export function Said({ s }: { s: State }) {
  return <div aria-live="polite">{s?.error && <p className="mt-3 rounded-lg bg-[#fdebe8] px-4 py-3 text-[#8f1a08]">{s.error}</p>}{s?.ok && <p className="mt-3 rounded-lg bg-foam px-4 py-3 text-deep">{s.ok}</p>}</div>;
}
export function Btn({ children, className = "btn go", name, value }: { children: ReactNode; className?: string; name?: string; value?: string }) {
  const busy = useContext(Busy);
  return <button className={className} name={name} value={value} disabled={busy}>{children}</button>;
}
