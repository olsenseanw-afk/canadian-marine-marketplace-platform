"use client";
import { useActionState } from "react";
import { checkCode, sendCode } from "@/app/actions";
import { Said } from "./Form";
export function Login({ next }: { next: string }) {
  const [a, send, sending] = useActionState(sendCode, null), [b, check, checking] = useActionState(checkCode, null);
  if (!a?.email) return <form action={send} className="mt-4"><p>No password to remember. We email you a code. New here? This makes your account too.</p><label className="mt-4">Email<input name="email" type="email" autoComplete="email" required /></label><button className="btn go mt-4" disabled={sending}>Email me a code</button><Said s={a} /></form>;
  return <><form action={check} className="mt-4"><p>We sent a code to <strong>{a.email}</strong>. It can take a minute. Check junk mail too.</p><input type="hidden" name="email" value={a.email} /><input type="hidden" name="next" value={next} />
    <label className="mt-4">Code<input name="code" inputMode="numeric" autoComplete="one-time-code" required autoFocus className="font-head text-2xl" /></label><button className="btn go mt-4" disabled={checking}>Sign in</button><Said s={b} /></form>
    <form action={send} className="mt-4"><input type="hidden" name="email" value={a.email} /><button className="quiet" disabled={sending}>Send a new code</button></form></>;
}
