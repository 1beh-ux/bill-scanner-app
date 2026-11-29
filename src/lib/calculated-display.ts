// Calculated fields shown like any other field (2026-11-29): the value plus what it is calculated from, for the
// read-only display with the "ƒ" mark (hover) in Lidé, the participant list and detail and the export picker.
// Pure. The participants' values come from fieldTextValues (document-variables.ts), the same as documents.
import { calcDeps, evaluateCalc, readCalcSpec } from "@/lib/field-calc";
import { profileValues } from "@/lib/portal-rules";

// kind: the calculation (age / join / template / if / builtin / contact / composite / app); from: its inputs' names.
export type CalcShown = { value: string; kind: string; from: string };
type FieldLike = { key: string; label: string; fieldType: string; kind?: string; options?: unknown };

export const isCalculatedField = (f: { fieldType: string; kind?: string }) => f.fieldType === "calculated" || f.fieldType === "composite" || f.kind === "computed";

/** The calculation's kind and its inputs' names (by the given fields' labels). */
export function calcSource(f: FieldLike, all: { key: string; label: string }[]): { kind: string; from: string } {
  const labelOf = new Map(all.map((x) => [x.key, x.label]));
  const name = (k: string) => labelOf.get(k) ?? (k === "datum_narozeni" ? "Datum narození" : k);
  const spec = readCalcSpec(f.fieldType, f.options);
  if (spec) return { kind: spec.kind, from: calcDeps(spec).map(name).join(", ") };
  if (f.fieldType === "composite") {
    const parts = (f.options as { parts?: unknown } | null)?.parts;
    return { kind: "join", from: Array.isArray(parts) ? parts.filter((p): p is string => typeof p === "string").map(name).join(", ") : "" };
  }
  return { kind: "app", from: "" };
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
