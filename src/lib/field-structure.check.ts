// Self-check: the one field structure (2026-11-30). npx tsx src/lib/field-structure.check.ts
import assert from "node:assert/strict";
import { readProfileSections, readStructure } from "@/lib/portal-rules";

// Old settings (own sections only): Základní, Podrobné first, the own sections keep their keys (level detailed).
const old = [{ key: "sw1augixt", label: "Zdravotní" }, { key: "s2ldtu0i3", label: "Výchovné" }];
assert.deepEqual(readStructure(old).map((s) => `${s.key}:${s.level}`), ["basic:basic", "detailed:detailed", "sw1augixt:detailed", "s2ldtu0i3:detailed"]);
// New settings: the order and names as stored, own sections with their level; readProfileSections keeps own only.
const now = [{ key: "sw1augixt", label: "Zdravotní", level: "detailed" }, { key: "basic", label: "Osobní údaje" }, { key: "sintern", label: "Interní", level: "basic" }, { key: "detailed", label: "Podrobné" }];
assert.deepEqual(readStructure(now).map((s) => `${s.key}:${s.label}:${s.level}`), ["sw1augixt:Zdravotní:detailed", "basic:Osobní údaje:basic", "sintern:Interní:basic", "detailed:Podrobné:detailed"]);
assert.deepEqual(readProfileSections(now).map((s) => s.key), ["sw1augixt", "sintern"]);
console.log("field structure ok");
