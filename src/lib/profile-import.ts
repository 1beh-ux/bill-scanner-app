// Pole → Nástroje → Import údajů do profilů (2026-11-29): fill organization fields on people's profiles from a
// table (pasted from a Google Sheet or a CSV) -- no event, Lidé stays the people database. Rows are matched to
// people by name + date of birth; without a date of birth by name only when exactly one person has it. Unmatched
// and ambiguous rows are listed, nothing is created. "Vyčistit u ostatních" (an option per import) empties the
// imported fields for people NOT in the table (yearly lists, e.g. "Člen rady PS 2027"). Pure planning here; the
// API applies the plan through updateProfile (which also pushes into connected events).
import { childKey, nameKey } from "@/lib/children";
import { toBoolean } from "@/lib/participant-fields";
import { parseLooseDate } from "@/lib/field-calc";

export type ImportPerson = { id: string; name: string; dateOfBirth: Date | null; values: Record<string, string> };
export type ImportField = { key: string; label: string; fieldType: string; options?: unknown };
export type ImportMap = { name?: number; first?: number; last?: number; dob?: number; fields: Record<string, number> };
export type PlanRow = { row: number; name: string; status: "matched" | "unmatched" | "ambiguous"; personId?: string; personName?: string; changes: { key: string; from: string; to: string }[] };
export type ImportPlan = { rows: PlanRow[]; cleared: { personId: string; name: string; keys: string[] }[]; counts: { matched: number; changed: number; unmatched: number; ambiguous: number; cleared: number } };

/** A table value as the field stores it: Ano/Ne → "true"/"false" for yes-no fields, a date as YYYY-MM-DD. */
export function storedValue(f: ImportField, raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  if (f.fieldType === "boolean" || f.fieldType === "consent") return toBoolean(v, f.options) ?? v;
  if (f.fieldType === "date") {
    const d = parseLooseDate(v);
    return d ? d.toISOString().slice(0, 10) : v;
  }
  return v;
}

export function planProfileImport(rows: string[][], map: ImportMap, fields: ImportField[], people: ImportPerson[], clearOthers: boolean): ImportPlan {
  const byKey = new Map<string, ImportPerson[]>();
  const byName = new Map<string, ImportPerson[]>();
  for (const p of people) {
    const k = childKey(p.name, p.dateOfBirth);
    if (k) byKey.set(k, [...(byKey.get(k) ?? []), p]);
    const n = nameKey(p.name);
    byName.set(n, [...(byName.get(n) ?? []), p]);
  }
  const cell = (r: string[], i?: number) => (i === undefined || i < 0 ? "" : (r[i] ?? "").trim());
  const fieldOf = new Map(fields.map((f) => [f.key, f]));
  const mapped = Object.entries(map.fields).filter(([k]) => fieldOf.has(k));
  const out: PlanRow[] = [];
  const matchedIds = new Set<string>();
  rows.forEach((r, idx) => {
    const name = (cell(r, map.name) || [cell(r, map.first), cell(r, map.last)].filter(Boolean).join(" ")).replace(/\s+/g, " ");
    if (!name) return;
    const dob = cell(r, map.dob) ? parseLooseDate(cell(r, map.dob)) : null;
    const k = dob ? childKey(name, dob) : null;
    const hits = k ? (byKey.get(k) ?? []) : (byName.get(nameKey(name)) ?? []);
    if (hits.length !== 1) {
      out.push({ row: idx + 2, name, status: hits.length ? "ambiguous" : "unmatched", changes: [] });
      return;
    }
    const p = hits[0];
    matchedIds.add(p.id);
    const changes = mapped.flatMap(([key, col]) => {
      const to = storedValue(fieldOf.get(key)!, cell(r, col));
      const from = p.values[key] ?? "";
      return to && to !== from ? [{ key, from, to }] : [];
    });
    out.push({ row: idx + 2, name, status: "matched", personId: p.id, personName: p.name, changes });
  });
  const keys = mapped.map(([k]) => k);
  const cleared = clearOthers
    ? people.filter((p) => !matchedIds.has(p.id)).flatMap((p) => {
        const has = keys.filter((k) => (p.values[k] ?? "") !== "");
        return has.length ? [{ personId: p.id, name: p.name, keys: has }] : [];
      })
    : [];
  return {
    rows: out,
    cleared,
    counts: {
      matched: out.filter((r) => r.status === "matched").length,
      changed: out.filter((r) => r.changes.length).length,
      unmatched: out.filter((r) => r.status === "unmatched").length,
      ambiguous: out.filter((r) => r.status === "ambiguous").length,
      cleared: cleared.length,
    },
  };
}
