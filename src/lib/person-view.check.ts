// Self-check: the person view engine (2026-11-30). npx tsx src/lib/person-view.check.ts
import assert from "node:assert/strict";
import { allows, columnsOf, contextList, readViews, resolveView, showsBlock } from "@/lib/person-view";

// Built-in defaults.
const health = resolveView("health", {});
assert.ok(showsBlock(health, "incidents") && !showsBlock(health, "registration"));
assert.ok(allows(health, "incidents") && !allows(health, "accept"));
assert.ok(showsBlock(resolveView("org", {}), "allEvents") && !showsBlock(resolveView("org", {}), "incidents"));
assert.ok(!showsBlock(resolveView("event", {}), "unused"));
// Organization overrides a list; the event overrides it again.
const org = readViews({ event: { hiddenBlocks: ["diet"] }, "custom:kuchyne": { label: "Kuchyně", base: "event", hiddenFields: ["alergie"] }, bogus: {}, "custom:BAD ID": {} });
assert.deepEqual(Object.keys(org).sort(), ["custom:kuchyne", "event"]);
assert.deepEqual(resolveView("event", org).hiddenBlocks, ["diet"]);
assert.deepEqual(resolveView("event", org, { event: { hiddenBlocks: ["guardians"] } }).hiddenBlocks, ["guardians"]);
// A custom context takes its base's defaults for what it doesn't set.
const k = resolveView("custom:kuchyne", org);
assert.equal(k.base, "event");
assert.deepEqual(k.hiddenFields, ["alergie"]);
assert.ok(!allows(k, "incidents"));
assert.deepEqual(contextList(org).map((c) => c.id), ["org", "event", "health", "custom:kuchyne"]);
// Layout: placed cards first, the rest by the context's defaults; unknown cards dropped.
const lay = resolveView("event", readViews({ event: { layout: [{ id: "guardians", column: 1 }, { id: "gone", column: 2 }, { id: "group:basic", column: 3 }] } }));
assert.deepEqual(columnsOf(lay, ["group:basic", "guardians", "registration", "allEvents"]), [["guardians"], ["registration"], ["group:basic", "allEvents"]]);
console.log("person view ok");
