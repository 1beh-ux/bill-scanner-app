// Self-check: the QR payment message with variables (2026-11-29). npx tsx src/lib/qr-message.check.ts
import assert from "node:assert/strict";
import { qrMessageFor } from "@/lib/document-variables";
import { buildSpaydString } from "@/lib/qr-platba";
const p = { name: "Ema Nováčková", firstName: "Ema", lastName: "Nováčková", customFieldValues: { oddil: "Dráčci" } };
assert.equal(qrMessageFor(p, { name: "Registrace 2027", qrMessage: null }, "1"), "Registrace 2027");
assert.equal(qrMessageFor(p, { name: "Registrace 2027", qrMessage: "Registrace {{participant_first_name}} {{participant_last_name}} ({{oddil}})" }, "1"), "Registrace Ema Nováčková (Dráčci)");
assert.ok(buildSpaydString("CZ6508000000192000145399", 600, qrMessageFor(p, { name: "R", qrMessage: "Registrace {{participant_first_name}} {{participant_last_name}}" }, "1")).includes("MSG:Registrace Ema Novackova"));
console.log("qr message ok");
