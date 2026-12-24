import { expect, test, vi } from "vitest";
import { openLocal } from "@/db";
import { rateLimits } from "@/db/schema";
import { consentCookie, readConsent } from "@/lib/consent";
import { policies } from "@/lib/policies";
import { allow } from "@/lib/rate-limit";

vi.mock("next/headers", () => ({}));

test("only a clear yes allows the map", () => {
  const first = (cookie: string) => cookie.split(";")[0];
  expect(readConsent("")).toBe("unset");
  expect(readConsent(`a=1; ${first(consentCookie("map", true))}`)).toBe("map");
  expect(readConsent(first(consentCookie("none", true)))).toBe("none");
  for (const odd of ["gulistan_consent=", "gulistan_consent=map", "gulistan_consent=0.map", "xgulistan_consent=1.map"]) expect(readConsent(odd)).toBe("unset");
  expect(consentCookie("map", true)).toContain("; Secure");
});

test("the site has the six policies the hotel asked for", () => {
  expect(Object.keys(policies).sort()).toEqual(["ai", "booking", "cancellation", "cookies", "privacy", "terms"]);
});

test("attempts still count up to the limit, and finished counts are deleted as the privacy policy says", async () => {
  const db = await openLocal();
  const start = new Date("2027-01-01T06:00:00Z"), later = new Date(start.getTime() + 11 * 60_000);
  expect(await allow(db, "x", 2, 10, "1.2.3.4", start)).toBe(true);
  expect(await allow(db, "x", 2, 10, "1.2.3.4", start)).toBe(true);
  expect(await allow(db, "x", 2, 10, "1.2.3.4", start)).toBe(false);
  expect(await allow(db, "x", 2, 10, "5.6.7.8", later)).toBe(true);
  expect((await db.select().from(rateLimits)).map((r) => r.key)).toEqual(["x:5.6.7.8"]);
});
