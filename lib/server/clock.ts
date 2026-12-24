import "server-only";
// The one source of "now" for business rules, so tests and the demo can move time forward.
const g = globalThis as unknown as { __skew?: number };
export const now = () => new Date(Date.now() + (g.__skew ?? 0));
export const plus = (ms: number, from = now()) => new Date(from.getTime() + ms);
export const MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000;
export function skipAhead(ms: number) { g.__skew = (g.__skew ?? 0) + ms; }
export function resetClock() { g.__skew = 0; }
