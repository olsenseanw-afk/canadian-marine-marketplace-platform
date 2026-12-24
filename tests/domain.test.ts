import { expect, test } from "vitest";
import * as Dm from "@/lib/domain";
import * as G from "@/lib/geo";
const D = { ...Dm, ...G };
test("automatic bidding price", () => {
  expect(D.bidPrice(5000, [])).toBe(5000); expect(D.bidPrice(5000, [90000])).toBe(5000); expect(D.bidPrice(5000, [90000, 9000])).toBe(9100); expect(D.bidPrice(5000, [9050, 9000])).toBe(9050); expect(D.bidPrice(5000, [9000, 9000])).toBe(9000);
});
test("money typed by people", () => {
  expect(D.toCents("$1,249.50")).toBe(124950); expect(D.toCents("20")).toBe(2000);
  for (const bad of ["", "abc", "-5", "1.234", "1e5"]) expect(D.toCents(bad)).toBeNaN();
});
test("tax by province", () => {
  expect(D.taxOn(10000, 2000, "ON", true, false)).toEqual({ gst: 1560, pst: 0 });
  expect(D.taxOn(10000, 0, "BC", false, true)).toEqual({ gst: 0, pst: 700 });
  expect(D.taxOn(10000, 0, "NS", true, true)).toEqual({ gst: 1400, pst: 0 });
});
test("business days skip weekends and Canadian holidays", () => {
  const f = (s: string, n: number) => D.addBusinessDays(new Date(s), n).toISOString().slice(0, 10);
  expect(f("2026-12-24T17:00:00Z", 3)).toBe("2026-12-30");         // Christmas, Boxing Day, weekend
  expect(f("2026-04-02T17:00:00Z", 1)).toBe("2026-04-06");         // Good Friday
  expect(f("2027-05-21T17:00:00Z", 1)).toBe("2027-05-25");         // Victoria Day
  expect(f("2026-10-09T17:00:00Z", 1)).toBe("2026-10-13");         // Thanksgiving
});
test("contact details are hidden, part numbers are not", () => {
  for (const s of ["call 705-555-0142", "me@boats.ca", "bob (at) mail (dot) com", "send e-transfer", "www.x.ca/y"]) expect(D.hideContact(s).hit).toBe(true);
  for (const s of ["Does it fit a 2008 Mercury 9.9?", "Part 47-43026T2 or 18-3214?", "14.75 x 19 pitch"]) expect(D.hideContact(s)).toEqual({ text: s, hit: false });
});
test("postal codes", () => {
  expect(D.parsePostal("l9y3z2")).toMatchObject({ postal: "L9Y 3Z2", province: "ON" });
  expect(D.parsePostal("90210")).toBeNull();
  const a = D.areaOf("M5V")!, b = D.areaOf("L9Y")!; expect(D.km(a, b)).toBeGreaterThan(90); expect(D.km(a, b)).toBeLessThan(150);
});
test("risky goods", () => {
  expect(D.itemRules("safety", "Orion flares").pickupOnly).toBe(true);
  expect(D.itemRules("safety", "Expired flares, 6 pack").banned).toBe(true);
  expect(D.itemRules("deck", "Winch handle")).toEqual({ banned: false, pickupOnly: false, serial: false });
});
test("deadlines run to the end of the day, either side of the clock change", () => {
  for (const [a, b] of [["2026-12-24T06:00:00Z", "2026-12-25T04:59:59Z"], ["2026-07-01T23:00:00Z", "2026-07-02T03:59:59Z"]]) expect(D.endOfDay(new Date(a)).toISOString()).toBe(b.replace("Z", ".000Z"));
});
