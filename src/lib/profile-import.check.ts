// Self-check: the profile import plan (2026-11-29). npx tsx src/lib/profile-import.check.ts
import assert from "node:assert/strict";
import { planProfileImport, type ImportPerson } from "@/lib/profile-import";

const people: ImportPerson[] = [
  { id: "a", name: "Jana Nováková", dateOfBirth: new Date("1985-02-01"), values: {} },
  { id: "b", name: "Petr Novák", dateOfBirth: null, values: { rada: "true" } },
  { id: "c", name: "Eva Malá", dateOfBirth: new Date("1990-01-01"), values: {} },
  { id: "d", name: "Eva Malá", dateOfBirth: new Date("2012-05-05"), values: {} },
  { id: "e", name: "Old Member", dateOfBirth: null, values: { rada: "true" } },
];
const fields = [{ key: "rada", label: "Člen rady PS 2027", fieldType: "boolean" }];
const rows = [
  ["Jana", "Nováková", "1. 2. 1985", "Ano"],
  ["Petr", "Novák", "", "ano"],
  ["Eva", "Malá", "", "Ano"],
  ["Nikdo", "Neznámý", "", "Ano"],
];
const plan = planProfileImport(rows, { first: 0, last: 1, dob: 2, fields: { rada: 3 } }, fields, people, true);
assert.equal(plan.rows[0].status, "matched");
assert.deepEqual(plan.rows[0].changes, [{ key: "rada", from: "", to: "true" }]);
assert.equal(plan.rows[1].status, "matched"); // by name, unambiguous
assert.equal(plan.rows[1].changes.length, 0); // already true
assert.equal(plan.rows[2].status, "ambiguous"); // two Eva Malá, no date
assert.equal(plan.rows[3].status, "unmatched");
assert.deepEqual(plan.cleared, [{ personId: "e", name: "Old Member", keys: ["rada"] }]); // c/d have no value
assert.equal(planProfileImport(rows, { first: 0, last: 1, dob: 2, fields: { rada: 3 } }, fields, people, false).cleared.length, 0);
// A plain list of names + a value set by hand; the ambiguous Eva resolved by a pick.
const list = [["Jana Nováková"], ["Eva Malá"]];
const p2 = planProfileImport(list, { name: 0, fields: {}, manual: { rada: "Ano" }, picks: { 3: "d" } }, fields, people, false);
assert.deepEqual(p2.rows[0].changes, [{ key: "rada", from: "", to: "true" }]);
assert.equal(p2.rows[1].status, "matched");
assert.equal(p2.rows[1].personId, "d");
assert.equal(planProfileImport(list, { name: 0, fields: {}, manual: { rada: "Ano" } }, fields, people, false).rows[1].candidates?.length, 2);
// Matching by another identifier: an e-mail alone, or an e-mail deciding between two people of the same name.
const withIds: ImportPerson[] = people.map((p) => ({ ...p, ids: { email: p.id === "c" ? ["eva@x.cz"] : p.id === "d" ? ["EVA.mala@y.cz"] : [] } }));
const byMail = planProfileImport([["", "eva.mala@y.cz"], ["Eva Malá", "eva@x.cz"]], { name: 0, match: [{ col: 1, key: "email" }], fields: {}, manual: { rada: "Ano" } }, fields, withIds, false);
assert.equal(byMail.rows[0].personId, "d");
assert.equal(byMail.rows[1].personId, "c");
console.log("profile import ok");
