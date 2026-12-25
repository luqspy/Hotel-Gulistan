import { expect, test, vi } from "vitest";
import { bookingsWorkbook } from "@/lib/excel";
import { network } from "@/lib/rate-limit";
import { fromAnotherSite, printable, readJson, readText } from "@/lib/request";
import { POST as book } from "@/app/api/bookings/route";
import { POST as webhook } from "@/app/api/payments/webhook/route";

vi.mock("next/headers", () => ({}));
const post = (body: BodyInit, headers: Record<string, string> = {}) => new Request("https://hotel.example/api", { method: "POST", body, headers });

test("one home counts as one visitor, however many addresses it has", () => {
  expect(network("203.0.113.9")).toBe("203.0.113.9");
  expect(network("::ffff:203.0.113.9")).toBe("203.0.113.9");
  expect(network("2001:db8:1:2:aaaa::1")).toBe(network("2001:0DB8:0001:2:bbbb:cccc:dddd:eeee"));
  expect(network("2001:db8::1")).toBe("2001:db8:0:0::/64");
  expect(network("2001:db8:1:3::1")).not.toBe(network("2001:db8:1:2::1"));
  expect(network("unknown")).toBe("unknown");
});

test("requests sent by another website are refused", async () => {
  expect(fromAnotherSite(post("{}"))).toBe(false);
  expect(fromAnotherSite(post("{}", { "sec-fetch-site": "same-origin" }))).toBe(false);
  expect(fromAnotherSite(post("{}", { "sec-fetch-site": "cross-site" }))).toBe(true);
  expect(fromAnotherSite(post("{}", { origin: "https://hotel.example" }))).toBe(false);
  expect(fromAnotherSite(post("{}", { origin: "https://evil.example" }))).toBe(true);
  expect(fromAnotherSite(post("{}", { origin: "null" }))).toBe(true);
  expect((await book(post("{}", { "sec-fetch-site": "cross-site" }))).status).toBe(403);
});

test("a huge body is refused without being read to the end", async () => {
  expect(await readText(post("नमस्ते"))).toBe("नमस्ते");
  expect(await readText(post("x".repeat(11)), 10)).toBeNull();
  expect(await readJson(post("x".repeat(70_000)))).toBeNull();
  expect(await readJson(post("not json"))).toBeNull();
  let pulled = 0;
  const endless = new ReadableStream({ pull(c) { pulled += 1; c.enqueue(new Uint8Array(64 * 1024)); } });
  const answer = await webhook(new Request("https://hotel.example", { method: "POST", body: endless, duplex: "half" } as RequestInit));
  expect(answer.status).toBe(413);
  expect(pulled).toBeLessThan(10);
});

test("a guest's name can't break the Excel file", async () => {
  expect(printable("A\u0001sha\u0000 \uD800Bhat")).toBe("Asha Bhat");
  expect(printable("आशा 😀\nBhat")).toBe("आशा 😀\nBhat");
  expect(await bookingsWorkbook([])).toBeInstanceOf(Buffer);
});
