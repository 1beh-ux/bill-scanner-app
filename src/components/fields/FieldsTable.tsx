"use client";

import ColumnFilter from "@/components/bills/ColumnFilter";
import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import type { FmOverview, OvField } from "./types";

// Round 2 (2026-11-23): the list view of the Fields screen is the "Kde se používá" table, editable in place --
// switches for yes/no, drop-downs for choices, a filter per column (Excel-like), row selection and one change
// for all selected rows. Single changes go through onPatch (saved at once, undo in the bar).
type Patch = (key: string, body: Record<string, unknown>, undo?: Record<string, unknown>) => Promise<boolean>;
type Col = {
  id: string;
  label: string;
  value: (f: OvField) => string; // what the filter compares
  can: (f: OvField) => boolean; // editable for this field
  body?: (f: OvField, v: string) => Record<string, unknown>; // the PATCH for a new value
  options?: { value: string; label: string }[]; // drop-down; absent = yes/no switch
};
const USES = ["lists", "health", "mail", "email", "documents", "import"] as const;
const usesOn = (f: OvField, u: string) => (u === "lists" ? f.surfaces.includes("list") : u === "health" ? f.surfaces.some((s) => s.startsWith("health")) : u === "mail" ? f.surfaces.includes("mail_list") : f.surfaces.includes(u));

export default function FieldsTable({ overview, selected, onSelect, onPatch, onChanged }: { overview: FmOverview; selected: string | null; onSelect: (id: string) => void; onPatch: Patch; onChanged: () => void }) {
  const { t } = useTranslations();
  // Excel-like filters (2026-11-30): per column the set of values shown (none = everything).
  const [filters, setFilters] = useState<Record<string, Set<string> | null>>({});
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<{ col: string; value: string }>({ col: "", value: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const [structure, setStructure] = useState<{ key: string; label: string; level: "basic" | "detailed"; builtin?: boolean }[]>([]);
  useEffect(() => {
    fetch("/api/organizations/profile-sections").then((r) => (r.ok ? r.json() : null)).then((d) => d && setStructure(d.structure)).catch(() => {});
  }, [overview]);
  const yes = t("fieldsManager.yes");
  const no = t("fieldsManager.no");
  const yn = (b: boolean) => (b ? "1" : "0");
  const groupLabel = (id: string) => {
    const g = overview.groups.find((x) => x.id === id);
    return g ? (g.label ?? t(g.labelKey ?? "")) : id;
  };
  const tmpl = (f: OvField) => f.fromTemplate && !f.calculated;
  // Event variables are rows too (2026-11-30): one value for the whole event; their section and portal visibility
  // decide where parents see them on the event's card. Only the organization's own (free) ones can be set.
  const varOf = new Map(overview.variables.map((v) => [v.key, v]));
  const isVar = (f: OvField) => (f.kind as string) === "variable";
  const varRows = overview.variables.map(
    (v) =>
      ({
        key: v.key, label: v.label, fieldType: "text", kind: "variable", group: "variable", storage: "event", calculated: false, deps: [], surfaces: [], active: true, inEvent: true,
        required: false, requiredDefault: null, portalAccess: v.portalVisible ? "read" : "hidden", level: null, profileSection: v.profileSection ?? null, fromTemplate: false, aliases: v.aliases,
        values: { profiles: 0, registrations: 0 }, sources: [], uses: [], system: false, locked: false, options: null, computedType: null,
      }) as unknown as OvField,
  );
  const allRows = [...overview.fields, ...varRows];
  const freeVar = (f: OvField) => isVar(f) && varOf.get(f.key)?.kind === "free";
  // Skupina (2026-11-30): only what kind of field it is -- fixed, calculated, standard, an event variable.
  const kindGroup = (f: OvField) => (isVar(f) ? "variable" : f.group === "fixed" || f.storage === "fixed" || f.system || f.locked ? "fixed" : f.calculated ? "calculated" : "standard");
  const cols: Col[] = useMemo(
    () => [
      { id: "inEvent", label: t("fieldsManager.table.inEvent"), value: (f) => yn(f.inEvent && f.active), can: (f) => f.fromTemplate && !f.system && !f.locked, body: (_f, v) => ({ inEvent: v === "1" }) },
      { id: "group", label: t("fieldsManager.group"), value: (f) => kindGroup(f), can: () => false },
      { id: "type", label: t("fieldsManager.panel.type"), value: (f) => f.fieldType, can: () => false },
      // "Jen pro tuto akci" (2026-11-30): off = saved to the person's profile (the normal case), on = only here.
      { id: "eventOnly", label: t("fieldsManager.table.eventOnly"), value: (f) => yn(f.storage === "event" && !f.calculated), can: tmpl, body: (_f, v) => ({ storage: v === "1" ? "event" : "profile" }) },
      { id: "required", label: t("fieldsManager.required"), value: (f) => yn(f.required || f.system), can: (f) => f.kind === "custom" && !f.locked, body: (_f, v) => ({ required: v === "1" }) },
      { id: "locked", label: t("fieldsManager.panel.lockedShort"), value: (f) => yn(f.locked || f.system), can: (f) => f.fromTemplate && !f.system, body: (_f, v) => ({ locked: v === "1" }) },
      ...USES.map((u): Col => ({ id: u, label: t(`fieldsManager.use.${u}`), value: (f) => yn(usesOn(f, u)), can: (f) => !(u === "import" && f.calculated), body: (_f, v) => ({ surface: { use: u, on: v === "1" } }) })),
      {
        id: "portal",
        label: t("fieldsManager.portal"),
        value: (f) => f.portalAccess ?? "",
        can: (f) => f.fromTemplate || freeVar(f),
        body: (_f, v) => ({ portalAccess: v }),
        options: ["edit", "approval", "read", "hidden"].map((a) => ({ value: a, label: t(`fieldsManager.portalAccess.${a}`) })),
      },
      {
        // The one field structure (2026-11-30): the field's section (Pole → Struktura); its level follows it.
        id: "section",
        label: t("fieldsManager.panel.section"),
        value: (f) => (f.profileSection && structure.some((x) => !x.builtin && x.key === f.profileSection) ? f.profileSection : (f.level ?? "basic")),
        can: (f) => (isVar(f) ? freeVar(f) : f.kind !== "form"),
        body: (f, v) => {
          const sec = structure.find((x) => x.key === v);
          if (!sec) return {};
          // An organization field: its own section, or Základní / Podrobné by level; any other: the key itself.
          return f.fromTemplate ? { profileSection: sec.builtin ? null : sec.key, level: sec.level } : { profileSection: sec.key };
        },
        options: structure.map((x) => ({ value: x.key, label: x.label })),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- isVar / freeVar / kindGroup only read overview.variables
    [t, structure, overview.variables],
  );
  const needle = q.trim().toLocaleLowerCase("cs");
  const rows = allRows.filter(
    (f) => (!needle || f.label.toLocaleLowerCase("cs").includes(needle) || f.key.toLowerCase().includes(needle)) && cols.every((c) => !filters[c.id] || filters[c.id]!.has(c.value(f))),
  );
  const shownText = (c: Col, v: string) => (c.options ? (c.options.find((o) => o.value === v)?.label ?? (v || "—")) : c.id === "group" ? t(`fieldsManager.kindGroup.${v}`) : c.id === "type" ? t(`fieldsManager.type.${v}`) : v === "1" ? yes : no);
  const distinct = (c: Col) => [...new Set(allRows.map(c.value))].sort();
  const filterValues = (c: Col) => distinct(c).map((v) => ({ value: v, count: allRows.filter((f) => c.value(f) === v).length }));
  void groupLabel;
  const allPicked = rows.length > 0 && rows.every((f) => picked.has(f.key));
  const bulkCol = cols.find((c) => c.id === bulk.col);

  async function applyBulk() {
    if (!bulkCol?.body || bulk.value === "") return;
    let done = 0;
    let skipped = 0;
    for (const key of picked) {
      const f = overview.fields.find((x) => x.key === key);
      if (!f || !editable(f, bulkCol) || bulkCol.value(f) === bulk.value) {
        skipped++;
        continue;
      }
      const res = await fetch(`/api/fields/${encodeURIComponent(key)}?event=${encodeURIComponent(overview.eventId ?? "")}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(bulkCol.body(f, bulk.value)) }).catch(() => null);
      if (res?.ok) done++;
      else skipped++;
    }
    setMsg(t("fieldsManager.table.bulkDone", { n: String(done), skipped: String(skipped) }));
    onChanged();
  }

  // Only "V akci" applies to a field the event doesn't use; nothing applies to the form's fixed questions.
  const editable = (f: OvField, c: Col) => f.kind !== "form" && (c.id === "inEvent" || f.inEvent) && c.can(f);
  // A variable row's change goes to the variables (section / portal visibility), a field's through onPatch.
  const patch: Patch = async (key, body, undo) => {
    const f = allRows.find((x) => x.key === key);
    if (!f || !isVar(f)) return onPatch(key, body, undo);
    const res = await fetch("/api/fields/variables", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: overview.eventId, key, ...("profileSection" in body && { profileSection: body.profileSection }), ...("portalAccess" in body && { portalVisible: body.portalAccess !== "hidden" }) }),
    }).catch(() => null);
    if (res?.ok) onChanged();
    return !!res?.ok;
  };
  const cell = (f: OvField, c: Col) => {
    const v = c.value(f);
    if (isVar(f) && !["group", "type", "section", "portal"].includes(c.id)) return <span className="text-mist">—</span>;
    if (!editable(f, c) || !c.body) return <span className={c.options || c.id === "group" || c.id === "type" ? "" : v === "1" ? "text-pine" : "text-mist"}>{c.options || c.id === "group" || c.id === "type" ? shownText(c, v) : v === "1" ? "●" : "○"}</span>;
    if (c.options)
      return (
        <select value={v} onChange={(e) => patch(f.key, c.body!(f, e.target.value), c.body!(f, v))} className="rounded border border-mist bg-paper px-1 py-0.5 text-[12px]">
          {c.options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      );
    return <input type="checkbox" checked={v === "1"} onChange={(e) => patch(f.key, c.body!(f, yn(e.target.checked)), c.body!(f, v))} aria-label={c.label} />;
  };
  const th = "px-1.5 py-1 text-left text-[11px] font-semibold text-ink-secondary align-bottom";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("fieldsManager.search")} className="rounded-lg border border-mist bg-paper px-3 py-1.5 text-[13px]" />
        {Object.values(filters).some((x) => !!x) && (
          <button type="button" onClick={() => setFilters({})} className="text-[12px] text-ember hover:underline">{t("fieldsManager.table.clearFilters")}</button>
        )}
        <span className="text-[12px] text-ink-secondary">{t("fieldsManager.table.count", { n: String(rows.length), all: String(allRows.length) })}</span>
      </div>
      {picked.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-ember/50 bg-paper p-2 text-[13px]">
          <span className="font-medium">{t("fieldsManager.table.selected", { n: String(picked.size) })}</span>
          <select value={bulk.col} onChange={(e) => setBulk({ col: e.target.value, value: "" })} className="rounded border border-mist bg-paper px-2 py-1">
            <option value="">{t("fieldsManager.table.setWhat")}</option>
            {cols.filter((c) => c.body).map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
          {bulkCol && (
            <select value={bulk.value} onChange={(e) => setBulk({ ...bulk, value: e.target.value })} className="rounded border border-mist bg-paper px-2 py-1">
              <option value="">—</option>
              {(bulkCol.options ?? [{ value: "1", label: yes }, { value: "0", label: no }]).map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          )}
          <button type="button" disabled={!bulkCol || bulk.value === ""} onClick={applyBulk} className="rounded-lg bg-ember px-3 py-1 text-white disabled:opacity-40">{t("fieldsManager.table.apply")}</button>
          <button type="button" onClick={() => setPicked(new Set())} className="text-[12px] text-ink-secondary hover:underline">{t("fieldsManager.cancel")}</button>
          {msg && <span className="text-ink-secondary">{msg}</span>}
        </div>
      )}
      <div className="max-h-[75vh] overflow-auto rounded-xl border border-mist bg-paper">
        <table className="w-full border-collapse text-[13px]">
          <thead className="sticky top-0 z-10 bg-paper-2">
            <tr>
              <th className={th}>
                <input type="checkbox" checked={allPicked} onChange={(e) => setPicked(e.target.checked ? new Set([...picked, ...rows.map((f) => f.key)]) : new Set([...picked].filter((k) => !rows.some((f) => f.key === k))))} aria-label={t("fieldsManager.table.selectAll")} />
              </th>
              <th className={th}>{t("fieldsManager.field")}</th>
              {cols.map((c) => (
                <th key={c.id} className={th}>
                  <div>{c.label}</div>
                  <ColumnFilter values={filterValues(c)} selected={filters[c.id] ?? null} onChange={(next) => setFilters({ ...filters, [c.id]: next })} t={t} label={(v) => shownText(c, v)} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((f) => (
              <tr key={`${isVar(f) ? "var" : "field"}:${f.key}`} className={`border-t border-mist ${selected === `${isVar(f) ? "var" : "field"}:${f.key}` ? "bg-paper-2" : ""} ${f.active ? "" : "text-ink-secondary"}`}>
                <td className="px-1.5 py-1">
                  <input type="checkbox" checked={picked.has(f.key)} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(f.key); else n.delete(f.key); return n; })} aria-label={f.label} />
                </td>
                <td className="px-1.5 py-1">
                  <button type="button" onClick={() => onSelect(`${isVar(f) ? "var" : "field"}:${f.key}`)} className={`text-left hover:underline ${f.calculated ? "decoration-dashed" : ""}`}>
                    {f.label} {(f.system || f.locked) && <span title={t(f.system ? "fieldsManager.panel.system" : "fieldsManager.panel.locked")}>🔒</span>}
                  </button>
                  <div className="font-mono text-[11px] text-ink-secondary">
                    {`{{${f.key}}}`}
                    {/* How many people have a value (2026-11-30): in profiles · in this event's registrations. */}
                    {!isVar(f) && (f.values.profiles > 0 || f.values.registrations > 0) && (
                      <span className="ml-1.5 rounded bg-paper-2 px-1 font-sans" title={t("fieldsManager.table.countHint", { profiles: String(f.values.profiles), registrations: String(f.values.registrations) })}>
                        👤 {f.values.profiles} · {f.values.registrations}
                      </span>
                    )}
                    {isVar(f) && varOf.get(f.key)?.value && <span className="ml-1.5 font-sans">= {varOf.get(f.key)!.value}</span>}
                  </div>
                </td>
                {cols.map((c) => (
                  <td key={c.id} className="px-1.5 py-1 text-center">{cell(f, c)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
