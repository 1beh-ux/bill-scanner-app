// Pole → Nástroje → Import údajů do profilů (2026-11-29): fill organization fields on people's profiles from a
// table (pasted from a Google Sheet or a CSV) -- no event, Lidé stays the people database. Rows are matched to
// people by name + date of birth; without a date of birth by name only when exactly one person has it. Unmatched
// and ambiguous rows are listed, nothing is created. "Vyčistit u ostatních" (an option per import) empties the
// imported fields for people NOT in the table (yearly lists, e.g. "Člen rady PS 2027"). Pure planning here; the
// API applies the plan through updateProfile (which also pushes into connected events).
import { childKey, nameKey } from "@/lib/children";
import { toBoolean } from "@/lib/participant-fields";
import { parseLooseDate } from "@/lib/field-calc";

// ids: what else identifies the person (2026-11-30): "email" / "phone" (their own and their guardians'), and any
// field's value by its key -- matched case-, space- and diacritics-insensitively (phones by their last 9 digits).
export type ImportPerson = { id: string; name: string; dateOfBirth: Date | null; values: Record<string, string>; ids?: Record<string, string[]> };
export type ImportField = { key: string; label: string; fieldType: string; options?: unknown };
// fields: column → field; manual (2026-11-30): field → one value for every matched person (a plain list of names
// is enough: "these 17 are Člen rady PS 2027 = Ano"); picks: row → the person chosen for an ambiguous name.
export type ImportMap = { name?: number; first?: number; last?: number; dob?: number; match?: { col: number; key: string }[]; fields: Record<string, number>; manual?: Record<string, string>; picks?: Record<number, string> };

/** An identifier as compared: no case, spaces or diacritics; a phone by its last 9 digits. */
export function normId(key: string, v: string): string {
  const s = v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, "");
  if (key === "phone") return s.replace(/\D/g, "").slice(-9);
  return s;
}
const idsOf = (p: ImportPerson, key: string) => (p.ids?.[key] ?? (p.values[key] ? [p.values[key]] : [])).map((v) => normId(key, v)).filter(Boolean);
export type Candidate = { id: string; name: string; dateOfBirth: string | null };
export type PlanRow = { row: number; name: string; status: "matched" | "unmatched" | "ambiguous"; personId?: string; personName?: string; candidates?: Candidate[]; picked?: boolean; changes: { key: string; from: string; to: string }[] };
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
  const manual = Object.entries(map.manual ?? {}).filter(([k, v]) => fieldOf.has(k) && typeof v === "string" && v.trim() !== "");
  const byId = new Map(people.map((p) => [p.id, p]));
  const asCandidate = (p: ImportPerson): Candidate => ({ id: p.id, name: p.name, dateOfBirth: p.dateOfBirth ? p.dateOfBirth.toISOString().slice(0, 10) : null });
  const out: PlanRow[] = [];
  const matchedIds = new Set<string>();
  rows.forEach((r, idx) => {
    const name = (cell(r, map.name) || [cell(r, map.first), cell(r, map.last)].filter(Boolean).join(" ")).replace(/\s+/g, " ");
    // Other identifiers in this row (e-mail, phone, any field): every one given must fit.
    const ids = (map.match ?? []).map((m) => ({ key: m.key, v: normId(m.key, cell(r, m.col)) })).filter((m) => m.v);
    if (!name && !ids.length) return;
    const dob = cell(r, map.dob) ? parseLooseDate(cell(r, map.dob)) : null;
    const k = name && dob ? childKey(name, dob) : null;
    const row = idx + 2;
    const fits = (p: ImportPerson) => ids.every((m) => idsOf(p, m.key).includes(m.v));
    let hits = name ? (k ? (byKey.get(k) ?? []) : (byName.get(nameKey(name)) ?? [])) : people;
    hits = hits.filter(fits);
    // A name nobody has (a nickname, a typo) but an identifier that fits exactly one person: that person.
    if (!hits.length && name && ids.length) hits = people.filter(fits);
    // An ambiguous name the admin has resolved: the picked person (only one of the candidates counts).
    const pickedId = map.picks?.[row];
    const picked = pickedId && hits.some((h) => h.id === pickedId) ? byId.get(pickedId) : undefined;
    if (hits.length !== 1 && !picked) {
      out.push({ row, name, status: hits.length ? "ambiguous" : "unmatched", candidates: hits.length ? hits.map(asCandidate) : undefined, changes: [] });
      return;
    }
    const p = picked ?? hits[0];
    matchedIds.add(p.id);
    const changes = [
      ...mapped.map(([key, col]) => [key, storedValue(fieldOf.get(key)!, cell(r, col))] as const),
      ...manual.map(([key, v]) => [key, storedValue(fieldOf.get(key)!, v)] as const),
    ].flatMap(([key, to]) => {
      const from = p.values[key] ?? "";
      return to && to !== from ? [{ key, from, to }] : [];
    });
    out.push({ row, name: name || ids.map((m) => cell(r, (map.match ?? []).find((x) => x.key === m.key)!.col)).join(", "), status: "matched", personId: p.id, personName: p.name, picked: !!picked, changes, candidates: picked ? hits.map(asCandidate) : undefined });
  });
  const keys = [...new Set([...mapped.map(([k]) => k), ...manual.map(([k]) => k)])];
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
