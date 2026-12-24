import fsa from "./fsa.json";

const POSTAL = /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z] ?\d[ABCEGHJ-NPRSTV-Z]\d$/;
const BY_LETTER: Record<string, string> = { A: "NL", B: "NS", C: "PE", E: "NB", G: "QC", H: "QC", J: "QC", K: "ON", L: "ON", M: "ON", N: "ON", P: "ON", R: "MB", S: "SK", T: "AB", V: "BC", Y: "YT" };
export function parsePostal(v: string) {
  const s = v.trim().toUpperCase().replace(/[\s-]/g, "");
  if (!POSTAL.test(s)) return null;
  const f = s.slice(0, 3), hit = (fsa as unknown as Record<string, [number, number, string]>)[f];
  const province = f[0] === "X" ? (/^X0[ABC]$/.test(f) ? "NU" : "NT") : BY_LETTER[f[0]];
  return { postal: f + " " + s.slice(3), province, lat: hit?.[0] ?? null, lng: hit?.[1] ?? null };
}
/** First three characters are enough for "near me". */
export function areaOf(v: string | undefined) {
  const f = (v ?? "").trim().toUpperCase().slice(0, 3);
  const hit = (fsa as unknown as Record<string, [number, number, string]>)[f];
  return hit ? { fsa: f, lat: hit[0], lng: hit[1] } : null;
}
export function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180, s = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.sqrt(s)));
}

