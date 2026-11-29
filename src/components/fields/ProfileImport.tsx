"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { useConfirm } from "@/components/ConfirmDialog";
import { parseTable } from "@/lib/planning-import";
import type { ImportPlan } from "@/lib/profile-import";

// Pole → Nástroje → Import údajů do profilů (2026-11-29, src/lib/profile-import.ts): paste a table (from a Google
// Sheet) or a CSV, pick the name / birth-date columns and which column fills which organization field, see the
// plan, then import. Nothing is written before "Importovat" + the confirmation.
type Field = { key: string; label: string; fieldType: string };
const NONE = -1;
const sel = "rounded-lg border border-mist bg-paper-2 px-2 py-1.5 text-[13px] text-ink";
const btn = "rounded-lg border border-mist px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2 disabled:opacity-50";
const btnPrimary = "rounded-lg bg-ember px-3 py-1.5 text-[13px] font-medium text-white hover:bg-ember-hover disabled:opacity-50";
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export default function ProfileImport() {
  const { t } = useTranslations();
  const confirm = useConfirm();
  const [fields, setFields] = useState<Field[]>([]);
  const [text, setText] = useState("");
  const [table, setTable] = useState<{ headers: string[]; rows: string[][] } | null>(null);
  const [cols, setCols] = useState({ name: NONE, first: NONE, last: NONE, dob: NONE });
  const [targets, setTargets] = useState<Record<number, string>>({});
  const [clearOthers, setClearOthers] = useState(false);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/fields/profile-import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "fields" }) })
      .then((r) => (r.ok ? r.json() : { fields: [] }))
      .then((d) => setFields(d.fields))
      .catch(() => {});
  }, []);

  function takeTable(s: string) {
    const [headers = [], ...rows] = parseTable(s);
    if (!headers.length) return;
    setTable({ headers, rows });
    setPlan(null);
    setMessage(null);
    // Guesses by the header names; everything stays changeable.
    const find = (...names: string[]) => headers.findIndex((h) => names.some((n) => fold(h).includes(n)));
    setCols({ name: find("jmeno a prijmeni", "cele jmeno"), first: find("krestni", "jmeno"), last: find("prijmeni"), dob: find("narozeni", "datum nar") });
    setTargets(Object.fromEntries(headers.flatMap((h, i) => {
      const f = fields.find((x) => fold(x.label) === fold(h) || fold(x.key) === fold(h));
      return f ? [[i, f.key]] : [];
    })));
  }

  const body = (action: "plan" | "apply") => ({
    action,
    rows: table?.rows ?? [],
    clearOthers,
    map: {
      ...(cols.name !== NONE ? { name: cols.name } : { first: cols.first !== NONE ? cols.first : undefined, last: cols.last !== NONE ? cols.last : undefined }),
      dob: cols.dob !== NONE ? cols.dob : undefined,
      fields: Object.fromEntries(Object.entries(targets).filter(([, k]) => k).map(([i, k]) => [k, Number(i)])),
    },
  });
  async function run(action: "plan" | "apply") {
    if (action === "apply" && plan && !(await confirm({ message: t("profileImport.confirm", { n: String(plan.counts.changed), cleared: String(plan.counts.cleared) }) }))) return;
    setBusy(true);
    setMessage(null);
    const res = await fetch("/api/fields/profile-import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body(action)) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setMessage(t("profileImport.failed"));
    const d = await res.json();
    setPlan(d.plan);
    if (d.applied) setMessage(t("profileImport.done", { n: String(d.plan.counts.changed), cleared: String(d.plan.counts.cleared) }));
  }

  const colSelect = (value: number, onChange: (v: number) => void, label: string) => (
    <label className="flex flex-col gap-1 text-[12px] text-ink-secondary">
      {label}
      <select value={value} onChange={(e) => (onChange(Number(e.target.value)), setPlan(null))} className={sel}>
        <option value={NONE}>—</option>
        {table?.headers.map((h, i) => (
          <option key={i} value={i}>
            {h || `#${i + 1}`}
          </option>
        ))}
      </select>
    </label>
  );
  const labelOf = (k: string) => fields.find((f) => f.key === k)?.label ?? k;
  const mappedCount = Object.values(targets).filter(Boolean).length;
  const nameOk = cols.name !== NONE || cols.first !== NONE || cols.last !== NONE;

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="text-[16px] font-semibold text-ink">{t("profileImport.title")}</h2>
        <p className="text-[13px] text-ink-secondary">{t("profileImport.hint")}</p>
      </div>
      {!table ? (
        <div className="flex flex-col gap-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} placeholder={t("profileImport.pastePlaceholder")} className="w-full rounded-lg border border-mist bg-paper-2 px-3 py-2 font-mono text-[12.5px] text-ink" />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!text.trim()} onClick={() => takeTable(text)} className={btnPrimary}>
              {t("profileImport.usePaste")}
            </button>
            <label className={btn + " cursor-pointer"}>
              {t("profileImport.file")}
              <input type="file" accept=".csv,.tsv,.txt" className="hidden" onChange={async (e) => e.target.files?.[0] && takeTable(await e.target.files[0].text())} />
            </label>
          </div>
        </div>
      ) : (
        <>
          <p className="text-[13px] text-ink">
            {t("profileImport.tableInfo", { rows: String(table.rows.length), cols: String(table.headers.length) })}{" "}
            <button type="button" onClick={() => (setTable(null), setPlan(null))} className="text-ember hover:underline">
              {t("profileImport.otherTable")}
            </button>
          </p>
          <div className="flex flex-col gap-2 rounded-lg border border-mist p-3">
            <strong className="text-[13px] text-ink">{t("profileImport.whoTitle")}</strong>
            <div className="flex flex-wrap gap-3">
              {colSelect(cols.name, (v) => setCols({ ...cols, name: v }), t("profileImport.colName"))}
              {colSelect(cols.first, (v) => setCols({ ...cols, first: v }), t("profileImport.colFirst"))}
              {colSelect(cols.last, (v) => setCols({ ...cols, last: v }), t("profileImport.colLast"))}
              {colSelect(cols.dob, (v) => setCols({ ...cols, dob: v }), t("profileImport.colDob"))}
            </div>
            <p className="text-[12px] text-ink-secondary">{t("profileImport.matchHint")}</p>
          </div>
          <div className="flex flex-col gap-2 rounded-lg border border-mist p-3">
            <strong className="text-[13px] text-ink">{t("profileImport.fieldsTitle")}</strong>
            <div className="grid gap-2 sm:grid-cols-2">
              {table.headers.map((h, i) =>
                [cols.name, cols.first, cols.last, cols.dob].includes(i) ? null : (
                  <label key={i} className="flex items-center gap-2 text-[13px] text-ink">
                    <span className="min-w-0 flex-1 truncate" title={h}>{h || `#${i + 1}`}</span>
                    <span className="text-ink-secondary">→</span>
                    <select value={targets[i] ?? ""} onChange={(e) => (setTargets({ ...targets, [i]: e.target.value }), setPlan(null))} className={sel + " max-w-[16rem]"}>
                      <option value="">{t("profileImport.skip")}</option>
                      {fields.map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )
              )}
            </div>
            <p className="text-[12px] text-ink-secondary">{t("profileImport.newFieldHint")}</p>
          </div>
          <label className="flex items-start gap-2 text-[13px] text-ink">
            <input type="checkbox" checked={clearOthers} onChange={(e) => (setClearOthers(e.target.checked), setPlan(null))} className="mt-0.5" />
            <span>
              {t("profileImport.clearOthers")}
              <span className="block text-[12px] text-ink-secondary">{t("profileImport.clearOthersHint")}</span>
            </span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || !nameOk || !mappedCount} onClick={() => run("plan")} className={btn}>
              {t("profileImport.preview")}
            </button>
            <button type="button" disabled={busy || !plan || plan.counts.changed + plan.counts.cleared === 0} onClick={() => run("apply")} className={btnPrimary}>
              {t("profileImport.apply")}
            </button>
          </div>
        </>
      )}
      {message && <p className="text-[13px] text-ink">{message}</p>}
      {plan && (
        <div className="flex flex-col gap-2 rounded-lg bg-paper-2 p-3 text-[13px]">
          <p className="font-medium text-ink">{t("profileImport.summary", { matched: String(plan.counts.matched), changed: String(plan.counts.changed), unmatched: String(plan.counts.unmatched), ambiguous: String(plan.counts.ambiguous), cleared: String(plan.counts.cleared) })}</p>
          <ul className="flex max-h-80 flex-col gap-0.5 overflow-auto">
            {plan.rows.map((r) => (
              <li key={r.row} className={r.status === "matched" ? "text-ink" : "text-amber-700"}>
                {t("profileImport.row", { n: String(r.row) })} {r.name} —{" "}
                {r.status === "matched"
                  ? r.changes.length
                    ? r.changes.map((c) => `${labelOf(c.key)}: ${c.from || "—"} → ${c.to}`).join(", ")
                    : t("profileImport.noChange")
                  : t(`profileImport.${r.status}`)}
              </li>
            ))}
            {plan.cleared.map((c) => (
              <li key={c.personId} className="text-ink-secondary">
                {c.name} — {t("profileImport.willClear", { fields: c.keys.map(labelOf).join(", ") })}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
