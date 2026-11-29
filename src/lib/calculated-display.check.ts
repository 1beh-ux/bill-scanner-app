// Self-check: calculated fields for display (2026-11-29). npx tsx src/lib/calculated-display.check.ts
import assert from "node:assert/strict";
import { participantCalculated, profileCalculated } from "@/lib/calculated-display";

const tpl = [
  { key: "datum_narozeni", label: "Datum narození", fieldType: "date" },
  { key: "vek_b", label: "Věk účastníka", fieldType: "calculated", options: { kind: "age", source: "datum_narozeni", asOf: "event_start" } },
  { key: "adresa", label: "Adresa", fieldType: "calculated", options: { kind: "join", parts: ["ulice", "mesto"], separator: ", " } },
  { key: "ulice", label: "Ulice", fieldType: "text" },
  { key: "mesto", label: "Město", fieldType: "text" },
];
const child = { name: "A B", firstName: "A", lastName: "B", dateOfBirth: new Date("2010-06-15"), fieldValues: { ulice: "Hlavní 1", mesto: "Brno" }, isAdult: false };
const r = profileCalculated(tpl, child, new Date("2026-11-29"));
assert.deepEqual(r.vek_b, { value: "16", kind: "age", from: "Datum narození", how: { asOf: "event_start" } });
assert.deepEqual(r.adresa, { value: "Hlavní 1, Brno", kind: "join", from: "Ulice, Město", how: { sep: ", " } });
assert.equal(profileCalculated(tpl, { ...child, dateOfBirth: null }, new Date("2026-11-29")).vek_b.value, "");
const p = participantCalculated([...tpl, { key: "price", label: "Cena", fieldType: "text", kind: "computed" }], { vek_b: "12", price: "600 Kč" });
assert.equal(p.vek_b.value, "12");
assert.deepEqual(p.price, { value: "600 Kč", kind: "app", from: "", how: { id: "other" } });
assert.equal(participantCalculated([{ key: "p", label: "Cena", fieldType: "text", kind: "computed", computedType: "effective_price" }], {}).p.how?.id, "price");
assert.ok(!("ulice" in p));
console.log("calculated display ok");
