// Calculated fields shown like any other field (2026-11-29): the value plus what it is calculated from, for the
// read-only display with the "ƒ" mark (hover) in Lidé, the participant list and detail and the export picker.
// Pure. The participants' values come from fieldTextValues (document-variables.ts), the same as documents.
import { calcDeps, evaluateCalc, readCalcSpec } from "@/lib/field-calc";
import { profileValues } from "@/lib/portal-rules";

// kind: the calculation (age / join / template / if / builtin / contact / app); from: its inputs' names; how: its
// settings for the hover (2026-11-29: "how is it calculated") -- asOf, sep, text, test, then, else, guardians, id.
export type CalcHow = Record<string, string>;
export type CalcShown = { value: string; kind: string; from: string; how?: CalcHow };
type FieldLike = { key: string; label: string; fieldType: string; kind?: string; options?: unknown; computedType?: string | null };

export const isCalculatedField = (f: { fieldType: string; kind?: string }) => f.fieldType === "calculated" || f.fieldType === "composite" || f.kind === "computed";

/** The calculation's kind and its inputs' names (by the given fields' labels). */
export function calcSource(f: FieldLike, all: { key: string; label: string }[]): { kind: string; from: string; how: CalcHow } {
  const labelOf = new Map(all.map((x) => [x.key, x.label]));
  const name = (k: string) => labelOf.get(k) ?? (k === "datum_narozeni" ? "Datum narození" : k === "participant_name" ? "Jméno" : k);
  const spec = readCalcSpec(f.fieldType, f.options);
  if (spec) {
    const from = calcDeps(spec).map(name).join(", ");
    switch (spec.kind) {
      case "age":
        return { kind: "age", from, how: typeof spec.asOf === "string" ? { asOf: spec.asOf } : { asOf: "date", date: spec.asOf.date } };
      case "join":
        return { kind: "join", from, how: { sep: spec.separator } };
      case "template":
        // The text with the fields' names in place of the {{keys}}.
        return { kind: "template", from, how: { text: spec.text.replace(/\{\{\s*([#^/]?)([A-Za-z0-9_]+)\s*\}\}/g, (_, m: string, k: string) => (m ? "" : `[${name(k)}]`)) } };
      case "if":
        return { kind: "if", from, how: typeof spec.test === "string" ? { test: spec.test, then: spec.then, else: spec.else } : { test: "equals", value: spec.test.equals, then: spec.then, else: spec.else } };
      case "contact":
        return { kind: "contact", from, how: { adult: spec.adult === "self" || spec.adult === "auto" || !spec.adult ? (spec.adult ?? "auto") : "field", guardians: spec.guardians } };
      case "builtin":
        return { kind: "app", from: "", how: { id: spec.id } };
    }
  }
  if (f.fieldType === "composite") {
    const o = (f.options ?? {}) as { parts?: unknown; separator?: unknown; template?: unknown };
    const parts = Array.isArray(o.parts) ? o.parts.filter((p): p is string => typeof p === "string") : [];
    return { kind: "join", from: parts.map(name).join(", "), how: { sep: typeof o.separator === "string" ? o.separator : " " } };
  }
  // Fixed calculated fields (price, VS, contact e-mail, membership, category, details).
  const ID: Record<string, string> = { effective_price: "price", variable_symbol: "variable_symbol", contact_email: "contact_email", membership_status: "membership_status", price_category: "price_category", details_status: "details_status" };
  return { kind: "app", from: "", how: { id: (f.computedType && ID[f.computedType]) || "other" } };
}

/** A participant's calculated fields, from the values documents use. */
export function participantCalculated(fields: FieldLike[], values: Record<string, string>): Record<string, CalcShown> {
  return Object.fromEntries(fields.filter(isCalculatedField).map((f) => [f.key, { value: values[f.key] ?? "", ...calcSource(f, fields) }]));
}

/**
 * A person's (Lidé) calculated organization fields: their profile values as the inputs; an age "k začátku akce"
 * counts to today here (no event).
 */
export function profileCalculated(
  templates: FieldLike[],
  child: { name: string; firstName: string | null; lastName: string | null; dateOfBirth: Date | null; fieldValues: unknown; isAdult: boolean; guardians?: { email: string; receivesCommunications: boolean }[] },
  today = new Date(),
): Record<string, CalcShown> {
  const values = profileValues(child);
  const out: Record<string, CalcShown> = {};
  for (const f of templates.filter((t) => t.fieldType === "calculated")) {
    const spec = readCalcSpec(f.fieldType, f.options);
    const value = spec
      ? evaluateCalc(spec, {
          valueOf: (k) => (k in out ? out[k].value : values[k] ?? (k === "participant_name" ? child.name : k === "is_adult" ? (child.isAdult ? "Ano" : "Ne") : undefined)),
          eventStart: today,
          today,
          person: { isAdult: child.isAdult, guardians: child.guardians ?? [], emailKeys: templates.filter((x) => x.fieldType === "email").map((x) => x.key) },
        })
      : "";
    out[f.key] = { value, ...calcSource(f, templates) };
  }
  return out;
}
