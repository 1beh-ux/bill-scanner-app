// Self-check for the ticket helpers: `npx tsx src/lib/tickets.check.ts`
import assert from "node:assert/strict";
import { orderCap, normalizeTicketCode, orderVs, readTicketSettings, remaining, ticketTypes, scanTime, validateOrder, withTicketTexts, seatOrder, tablesLine } from "@/lib/tickets";
import { readPriceRules } from "@/lib/price-rules";

const start = new Date("2027-02-13");
const settings = readTicketSettings({ maxPerOrder: 6, totalCapacity: 10 }, start);
assert.equal(settings.vsPrefix, "279");
assert.equal(readTicketSettings({ vsPrefix: "12a" }, start).vsPrefix, "279");
assert.equal(readTicketSettings({ docTemplate: "1AbC-def_ghijklmnopqrstuv" }, start).docTemplate, "1AbC-def_ghijklmnopqrstuv");
assert.equal(readTicketSettings({ docTemplate: "x/../y" }, start).docTemplate, null);
assert.equal(settings.showLeft, true);
assert.match(scanTime("2026-10-21T18:15:03Z"), /21\. ?10\. ?2026.*20:15:03/);
assert.deepEqual(readTicketSettings({ texts: { payHint: " Platba ", bogus: "x", note: "  " }, showLeft: false }, start), { ...readTicketSettings({}, start), showLeft: false, texts: { payHint: "Platba" } });
{
  const tt = withTicketTexts((k, v) => `${k}|${v?.number ?? ""}`, { doneTitle: "Díky, objednávka {number}" });
  assert.equal(tt("ticketForm.doneTitle", { number: "5" }), "Díky, objednávka 5");
  assert.equal(tt("ticketForm.payHint"), "ticketForm.payHint|");
}
assert.equal(readTicketSettings(null, start).maxPerOrder, 10);
assert.equal(orderVs("279", 12), "2790012");

const types = ticketTypes(
  readPriceRules({ categories: [{ key: "std", label: "Vstupné", priceCzk: 300, forAdults: true, capacity: 8 }, { key: "stu", label: "Student", priceCzk: 150, forAdults: true, capacity: 3 }] })
);
assert.deepEqual(types.map((t) => t.capacity), [8, 3]);
assert.deepEqual(remaining(types, settings, { std: 7, stu: 1 }), { perType: { std: 1, stu: 2 }, total: 2 });
assert.deepEqual(remaining(types, { ...settings, totalCapacity: null }, { std: 2 }), { perType: { std: 6, stu: 3 }, total: null });

const ok = validateOrder({ buyerName: " Jana ", email: "jana@example.com", counts: { std: 2, stu: 1, nope: 4 } }, { types, settings, sold: {} });
assert.ok(ok.ok);
if (ok.ok) {
  assert.equal(ok.data.totalCzk, 750);
  assert.equal(ok.data.buyerName, "Jana");
  assert.deepEqual(ok.data.items.map((i) => i.count), [2, 1]);
}
const bad = (body: object, sold: Record<string, number> = {}) => {
  const r = validateOrder(body, { types, settings, sold });
  return r.ok ? [] : r.errors;
};
assert.deepEqual(bad({ buyerName: "", email: "x", counts: {} }), ["name", "email", "count"]);
assert.deepEqual(bad({ buyerName: "A", email: "a@b.cz", counts: { std: 7 } }), ["max"]);
assert.deepEqual(bad({ buyerName: "A", email: "a@b.cz", counts: { stu: 3 } }, { stu: 1 }), ["sold_out.stu"]);
assert.deepEqual(bad({ buyerName: "A", email: "a@b.cz", counts: { std: 2, stu: 1 } }, { std: 6, stu: 2 }), ["sold_out"]);
assert.deepEqual(bad({ buyerName: "A", email: "a@b.cz", counts: { std: 1, stu: 1 } }, { stu: 3 }), ["sold_out.stu"]);
assert.deepEqual(bad({ buyerName: "A", email: "a@b.cz", counts: { std: 2.5 } }), ["count"]);

assert.equal(normalizeTicketCode(" abcd-efgh 2345 "), "ABCDEFGH2345");
// R4-9 (audit2): "+" stops at the per-order maximum or what's left in total, whichever is smaller.
assert.equal(orderCap(10, 3), 3);
assert.equal(orderCap(4, 20), 4);
assert.equal(orderCap(4, null), 4);
assert.equal(orderCap(4, 0), 0);
// 2026-12-18: unpaid-order days, organizer copies, list columns are cleaned.
const extra = readTicketSettings({ remindAfterDays: 3, cancelAfterDays: 0, organizerEmails: ["a@b.cz", "nope"], organizerCopy: { ticket_order: "notice", ticket_send: "x" }, listColumns: ["number", 5] }, start);
assert.equal(extra.remindAfterDays, 3);
assert.equal(extra.cancelAfterDays, null);
assert.deepEqual(extra.organizerEmails, ["a@b.cz"]);
assert.deepEqual(extra.organizerCopy, { ticket_order: "notice" });
assert.deepEqual(extra.listColumns, ["number"]);
// Tables (2026-12-22).
const tables = (free: number[]) => new Map(free.map((f, i) => [i + 1, f]));
assert.deepEqual(seatOrder(tables([6, 6, 6]), 6, 6), [1, 1, 1, 1, 1, 1]); // a group of 6 = a whole table
assert.deepEqual(seatOrder(tables([2, 6, 6]), 2, 6), [1, 1]); // fills a partly taken table first
assert.deepEqual(seatOrder(tables([3, 2, 6]), 2, 6), [2, 2]); // the fullest table it fits
assert.deepEqual(seatOrder(tables([6, 6, 6]), 8, 6), [1, 1, 1, 1, 1, 1, 2, 2]); // 8 = a whole table + 2
assert.deepEqual(seatOrder(tables([1, 6]), 4, 6), [2, 2, 2, 2]); // never split when it fits one table
assert.deepEqual(seatOrder(tables([3, 3]), 4, 6), [1, 1, 1, 2]); // split only when nothing else fits
assert.equal(seatOrder(tables([1, 1]), 3, 6), null); // not enough places
assert.equal(tablesLine([8, null, 7, 8]), "7, 8");
const seated = readTicketSettings({ tables: { count: 2, size: 6, types: ["a", "b"] } }, new Date("2027-02-01"));
assert.deepEqual(seated.tables, { count: 2, size: 6, types: ["a", "b"], own: null });
assert.equal(readTicketSettings({ tables: { count: 2, size: 6, types: [] } }, new Date("2027-02-01")).tables, null);
const tt = [{ key: "a", label: "A", priceCzk: 400, capacity: null }, { key: "b", label: "B", priceCzk: 300, capacity: null }, { key: "c", label: "C", priceCzk: 200, capacity: null }];
assert.deepEqual(remaining(tt, seated, { a: 5, b: 4, c: 50 }).perType, { a: 3, b: 3, c: null }); // 12 places, 9 sold, standing unlimited
const v = validateOrder({ buyerName: "X", email: "x@y.cz", counts: { a: 2, b: 2 } }, { types: tt, settings: seated, sold: { a: 5, b: 4 } });
assert.equal(v.ok, false); // 4 places at tables wanted, 3 left
assert.deepEqual(seatOrder(tables([4, 6, 6]), 2, 6, 3), [2, 2]); // own table while fewer than 3 are taken
assert.deepEqual(seatOrder(tables([4, 4, 4, 6]), 2, 6, 3), [1, 1]); // 3 taken: merged
assert.deepEqual(seatOrder(tables([5, 5]), 2, 6, 5), [1, 1]); // no empty table left: merged anyway
assert.equal(readTicketSettings({ tables: { count: 20, size: 6, types: ["a"], own: 15 } }, new Date("2027-02-01")).tables?.own, 15);
console.log("tickets ok");
