// Self-check: a yes/no / consent answer as the server stores it (2026-12-01). npx tsx src/lib/consent-answer.check.ts
import assert from "node:assert/strict";
import { cleanFieldValue } from "@/lib/registration-fields";

const consent = { fieldType: "consent", options: { prefill: true, docFormat: "crossed" } };
for (const yes of ["true", "ANO", "Ano", "ano", "x", "1"]) assert.equal(cleanFieldValue(consent, yes), "true", yes);
for (const no of ["false", "NE", "Ne", "0"]) assert.equal(cleanFieldValue(consent, no), "false", no);
assert.equal(cleanFieldValue(consent, ""), "");
assert.equal(cleanFieldValue({ fieldType: "boolean", options: null }, "ANO"), "true");
console.log("consent answer ok");
