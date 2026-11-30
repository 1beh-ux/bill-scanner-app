// Self-check: moving an item between lists (2026-11-30). npx tsx src/components/person/drag-columns.check.ts
import assert from "node:assert/strict";
import { moveItem } from "@/components/person/DragColumns";

const L = [{ id: "a", items: [{ id: "1" }, { id: "2" }, { id: "3" }] }, { id: "b", items: [{ id: "4" }] }];
assert.deepEqual(moveItem(L, "1", "a", 3)[0].items.map((x) => x.id), ["2", "3", "1"]); // down within: index adjusted
assert.deepEqual(moveItem(L, "3", "a", 0)[0].items.map((x) => x.id), ["3", "1", "2"]);
const m = moveItem(L, "2", "b", 0);
assert.deepEqual([m[0].items.map((x) => x.id), m[1].items.map((x) => x.id)], [["1", "3"], ["2", "4"]]);
console.log("drag columns ok");
