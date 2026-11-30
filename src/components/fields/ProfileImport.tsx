"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { useConfirm } from "@/components/ConfirmDialog";
import { parseTable } from "@/lib/planning-import";
import type { ImportPlan } from "@/lib/profile-import";
import { NewFieldForm } from "@/components/fields/FieldEditors";
import type { FmOverview } from "@/components/fields/types";

// Pole → Nástroje → Import údajů do profilů (2026-11-29, src/lib/profile-import.ts). Paste a table (from a Google
// Sheet) or a CSV -- a plain list of names is enough -- pair the people, decide what to set: a column → a field,
// and / or a value set by hand for everybody in the list (a new field can be created right here), resolve names
// that fit several people, see the plan, then import. Nothing is written before "Importovat" + the confirmation.
type Field = { key: string; label: string; fieldType: string; options?: unknown; level?: string | null; profileSection?: string | null; portalAccess?: string | null };
const NONE = -1;
const sel = "rounded-lg border border-mist bg-paper-2 px-2 py-1.5 text-[13px] text-ink";
const inp = "rounded-lg border border-mist bg-paper-2 px-2 py-1.5 text-[13px] text-ink";
const btn = "rounded-lg border border-mist px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2 disabled:opacity-50";
const btnPrimary = "rounded-lg bg-ember px-3 py-1.5 text-[13px] font-medium text-white hover:bg-ember-hover disabled:opacity-50";
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const optionList = (o: unknown) => (Array.isArray(o) ? o.filter((x): x is string => typeof x === "string") : []);
const date = (d: string | null) => (d ? new Date(d).toLocaleDateString("cs-CZ", { timeZone: "UTC" }) : "—");

export default function ProfileImport({ overview }: { overview: FmOverview | null }) {
  const { t } = useTranslations();
  const confirm = useConfirm();
  const [fields, setFields] = useState<Field[]>([]);
  const [sections, setSections] = useState<{ key: string; label: string }[]>([]);
  // Other identifying columns (2026-11-30): column → e-mail / phone / any field.
  const [match, setMatch] = useState<{ col: number; key: string }[]>([]);
  const [text, setText] = useState("");
  const [hasHeader, setHasHeader] = useState(true);
  const [table, setTable] = useState<{ headers: string[]; rows: string[][] } | null>(null);
  const [cols, setCols] = useState({ name: NONE, first: NONE, last: NONE, dob: NONE });
  const [targets, setTargets] = useState<Record<number, string>>({});
  // Values set by hand for everybody in the list: field → value.
  const [manual, setManual] = useState<{ key: string; value: string }[]>([]);
  // Ambiguous names: row → the chosen person.
  const [picks, setPicks] = useState<Record<number, string>>({});
  const [creating, setCreating] = useState(false);
  const [clearOthers, setClearOthers] = useState(false);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const loadFields = () =>
    fetch("/api/fields/profile-import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "fields" }) })
      .then((r) => (r.ok ? r.json() : { fields: [] }))
      .then((d) => (setFields(d.fields), setSections(d.sections ?? [])))
      .catch(() => {});
  useEffect(() => {
    loadFields();
  }, []);

  function takeTable(s: string) {
    const all = parseTable(s).filter((r) => r.some((c) => c.trim()));
    if (!all.length) return;
    const width = Math.max(...all.map((r) => r.length));
    const [headers, rows] = hasHeader ? [all[0], all.slice(1)] : [Array.from({ length: width }, (_, i) => t("profileImport.column", { n: String(i + 1) })), all];
    setTable({ headers, rows });
    setPlan(null);
    setPicks({});
    setMessage(null);
    // Guesses by the header names; a one-column list = full names. Everything stays changeable.
    const find = (...names: string[]) => (hasHeader ? headers.findIndex((h) => names.some((n) => fold(h).includes(n))) : NONE);
    const name = width === 1 ? 0 : find("jmeno a prijmeni", "cele jmeno");
    setCols({ name, first: name === NONE ? find("krestni", "jmeno") : NONE, last: name === NONE ? find("prijmeni") : NONE, dob: find("narozeni", "datum nar") });
    setTargets(Object.fromEntries(headers.flatMap((h, i) => {
      const f = hasHeader ? fields.find((x) => fold(x.label) === fold(h) || fold(x.key) === fold(h)) : undefined;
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
      match: match.filter((m) => m.col !== NONE && m.key),
      fields: Object.fromEntries(Object.entries(targets).filter(([, k]) => k).map(([i, k]) => [k, Number(i)])),
      manual: Object.fromEntries(manual.filter((m) => m.key && m.value.trim()).map((m) => [m.key, m.value])),
      picks,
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
    if (d.applied) {
      // Done: everything back to the start, only the result stays.
      setMessage(t("profileImport.done", { n: String(d.plan.counts.changed), cleared: String(d.plan.counts.cleared) }));
      setTable(null);
      setText("");
      setPlan(null);
      setTargets({});
      setManual([]);
      setMatch([]);
      setPicks({});
      setClearOthers(false);
    }
  }

  // A new field through Pole's own form (everything it can set); then set by hand in this import.
  async function fieldCreated(key: string | null) {
    setCreating(false);
    if (!key) return;
    await loadFields();
    setManual([...manual.filter((m) => m.key), { key, value: "" }]);
    setPlan(null);
  }
  // A field picker grouped like everywhere else: Základní, Podrobné, own sections, Interní.
  const fieldOptions = (extra?: React.ReactNode) => {
    const valid = (f: Field) => !!f.profileSection && sections.some((x) => x.key === f.profileSection);
    const groups = [
      { label: t("person.groupBasic"), items: fields.filter((f) => f.portalAccess !== "hidden" && f.level !== "detailed" && !valid(f)) },
      { label: t("person.groupDetailed"), items: fields.filter((f) => f.portalAccess !== "hidden" && f.level === "detailed" && !valid(f)) },
      ...sections.map((x) => ({ label: x.label, items: fields.filter((f) => f.portalAccess !== "hidden" && f.profileSection === x.key) })),
      { label: t("person.groupInternal"), items: fields.filter((f) => f.portalAccess === "hidden") },
    ].filter((g) => g.items.length);
    return (
      <>
        {extra}
        {groups.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.items.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
          </optgroup>
        ))}
      </>
    );
  };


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
  const fieldOf = (k: string) => fields.find((f) => f.key === k);
  const labelOf = (k: string) => fieldOf(k)?.label ?? k;
  // The value input of a field set by hand: Ano / Ne, its options, or text.
  const valueInput = (m: { key: string; value: string }, i: number) => {
    const f = fieldOf(m.key);
    const set = (value: string) => (setManual(manual.map((x, j) => (j === i ? { ...x, value } : x))), setPlan(null));
    if (!f) return null;
    if (f.fieldType === "boolean" || f.fieldType === "consent")
      return (
        <select value={m.value} onChange={(e) => set(e.target.value)} className={sel}>
          <option value="">—</option>
          <option value="true">{t("common.yes")}</option>
          <option value="false">{t("common.no")}</option>
        </select>
      );
    if (f.fieldType === "select" && optionList(f.options).length)
      return (
        <select value={m.value} onChange={(e) => set(e.target.value)} className={sel}>
          <option value="">—</option>
          {optionList(f.options).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    return <input value={m.value} onChange={(e) => set(e.target.value)} className={inp} placeholder={t("profileImport.valuePlaceholder")} />;
  };
  const mappedCount = Object.values(targets).filter(Boolean).length + manual.filter((m) => m.key && m.value.trim()).length;
  const nameOk = cols.name !== NONE || cols.first !== NONE || cols.last !== NONE || match.some((m) => m.col !== NONE && m.key);
  const ambiguous = plan?.rows.filter((r) => r.candidates && r.candidates.length > 1) ?? [];
  const unresolved = plan?.rows.filter((r) => r.status === "ambiguous").length ?? 0;

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="text-[16px] font-semibold text-ink">{t("profileImport.title")}</h2>
        <p className="text-[13px] text-ink-secondary">{t("profileImport.hint")}</p>
      </div>
      {!table ? (
        <div className="flex flex-col gap-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} placeholder={t("profileImport.pastePlaceholder")} className="w-full rounded-lg border border-mist bg-paper-2 px-3 py-2 font-mono text-[12.5px] text-ink" />
          <label className="flex items-center gap-2 text-[13px] text-ink">
            <input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} />
            {t("profileImport.hasHeader")}
          </label>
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
            <strong className="text-[13px] text-ink">1 · {t("profileImport.whoTitle")}</strong>
            <div className="flex flex-wrap gap-3">
              {colSelect(cols.name, (v) => setCols({ ...cols, name: v }), t("profileImport.colName"))}
              {colSelect(cols.first, (v) => setCols({ ...cols, first: v }), t("profileImport.colFirst"))}
              {colSelect(cols.last, (v) => setCols({ ...cols, last: v }), t("profileImport.colLast"))}
              {colSelect(cols.dob, (v) => setCols({ ...cols, dob: v }), t("profileImport.colDob"))}
            </div>
            {match.map((m, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 text-[13px]">
                <select value={m.col} onChange={(e) => (setMatch(match.map((x, j) => (j === i ? { ...x, col: Number(e.target.value) } : x))), setPlan(null))} className={sel}>
                  <option value={NONE}>{t("profileImport.pickColumn")}</option>
                  {table.headers.map((h, c) => (
                    <option key={c} value={c}>
                      {h || `#${c + 1}`}
                    </option>
                  ))}
                </select>
                <span className="text-ink-secondary">=</span>
                <select value={m.key} onChange={(e) => (setMatch(match.map((x, j) => (j === i ? { ...x, key: e.target.value } : x))), setPlan(null))} className={sel + " max-w-[18rem]"}>
                  {fieldOptions(
                    <>
                      <option value="">{t("profileImport.pickField")}</option>
                      <option value="email">{t("profileImport.idEmail")}</option>
                      <option value="phone">{t("profileImport.idPhone")}</option>
                    </>
                  )}
                </select>
                <button type="button" aria-label={t("common.delete")} onClick={() => (setMatch(match.filter((_, j) => j !== i)), setPlan(null))} className="px-1 text-red-600">
                  ×
                </button>
              </div>
            ))}
            <button type="button" onClick={() => setMatch([...match, { col: NONE, key: "email" }])} className={btn + " self-start"}>
              + {t("profileImport.addIdentifier")}
            </button>
            <p className="text-[12px] text-ink-secondary">{t("profileImport.matchHint2")}</p>
          </div>

          <div className="flex flex-col gap-2 rounded-lg border border-mist p-3">
            <strong className="text-[13px] text-ink">2 · {t("profileImport.whatTitle")}</strong>
            <span className="text-[12.5px] font-medium text-ink">{t("profileImport.manualTitle")}</span>
            {manual.map((m, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 text-[13px]">
                <select value={m.key} onChange={(e) => (setManual(manual.map((x, j) => (j === i ? { key: e.target.value, value: "" } : x))), setPlan(null))} className={sel + " max-w-[18rem]"}>
                  {fieldOptions(<option value="">{t("profileImport.pickField")}</option>)}
                </select>
                <span className="text-ink-secondary">=</span>
                {valueInput(m, i)}
                <button type="button" aria-label={t("common.delete")} onClick={() => (setManual(manual.filter((_, j) => j !== i)), setPlan(null))} className="px-1 text-red-600">
                  ×
                </button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setManual([...manual, { key: "", value: "" }])} className={btn}>
                + {t("profileImport.addManual")}
              </button>
              {!creating && overview && (
                <button type="button" onClick={() => setCreating(true)} className={btn}>
                  + {t("profileImport.newField")}
                </button>
              )}
            </div>
            {creating && overview && (
              <div className="rounded-lg bg-paper-2 p-2">
                <NewFieldForm overview={overview} onDone={fieldCreated} />
              </div>
            )}
            {table.headers.some((_, i) => ![cols.name, cols.first, cols.last, cols.dob, ...match.map((m) => m.col)].includes(i)) && (
              <>
                <span className="mt-2 text-[12.5px] font-medium text-ink">{t("profileImport.fieldsTitle")}</span>
                <div className="grid gap-2 sm:grid-cols-2">
                  {table.headers.map((h, i) =>
                    [cols.name, cols.first, cols.last, cols.dob, ...match.map((m) => m.col)].includes(i) ? null : (
                      <label key={i} className="flex items-center gap-2 text-[13px] text-ink">
                        <span className="min-w-0 flex-1 truncate" title={h}>{h || `#${i + 1}`}</span>
                        <span className="text-ink-secondary">→</span>
                        <select value={targets[i] ?? ""} onChange={(e) => (setTargets({ ...targets, [i]: e.target.value }), setPlan(null))} className={sel + " max-w-[16rem]"}>
                          {fieldOptions(<option value="">{t("profileImport.skip")}</option>)}
                        </select>
                      </label>
                    )
                  )}
                </div>
              </>
            )}
          </div>

          <label className="flex items-start gap-2 text-[13px] text-ink">
            <input type="checkbox" checked={clearOthers} onChange={(e) => (setClearOthers(e.target.checked), setPlan(null))} className="mt-0.5" />
            <span>
              {t("profileImport.clearOthers")}
              <span className="block text-[12px] text-ink-secondary">{t("profileImport.clearOthersHint")}</span>
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy || !nameOk || !mappedCount} onClick={() => run("plan")} className={btn}>
              {t("profileImport.preview")}
            </button>
            <button type="button" disabled={busy || !plan || plan.counts.changed + plan.counts.cleared === 0} onClick={() => run("apply")} className={btnPrimary}>
              {t("profileImport.apply")}
            </button>
            {!nameOk && <span className="text-[12px] text-amber-700">{t("profileImport.needName")}</span>}
            {nameOk && !mappedCount && <span className="text-[12px] text-amber-700">{t("profileImport.needWhat")}</span>}
          </div>
        </>
      )}
      {message && <p className="text-[13px] text-ink">{message}</p>}

      {plan && ambiguous.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border border-amber-500/70 bg-amber-500/10 p-3 text-[13px]">
          <strong className="text-ink">{t("profileImport.whichTitle", { n: String(unresolved) })}</strong>
          {ambiguous.map((r) => (
            <label key={r.row} className="flex flex-wrap items-center gap-2">
              <span>
                {t("profileImport.row", { n: String(r.row) })} <b>{r.name}</b>
              </span>
              <select value={picks[r.row] ?? ""} onChange={(e) => setPicks({ ...picks, [r.row]: e.target.value })} className={sel}>
                <option value="">{t("profileImport.pickPerson")}</option>
                {r.candidates!.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({date(c.dateOfBirth)})
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button type="button" disabled={busy} onClick={() => run("plan")} className={btn + " self-start"}>
            {t("profileImport.applyPicks")}
          </button>
        </div>
      )}

      {plan && (
        <div className="flex flex-col gap-2 rounded-lg bg-paper-2 p-3 text-[13px]">
          <p className="font-medium text-ink">{t("profileImport.summary", { matched: String(plan.counts.matched), changed: String(plan.counts.changed), unmatched: String(plan.counts.unmatched), ambiguous: String(plan.counts.ambiguous), cleared: String(plan.counts.cleared) })}</p>
          <ul className="flex max-h-80 flex-col gap-0.5 overflow-auto">
            {plan.rows.map((r) => (
              <li key={r.row} className={r.status === "matched" ? "text-ink" : "text-amber-700"}>
                {t("profileImport.row", { n: String(r.row) })} {r.name}
                {r.picked && ` → ${r.personName}`} —{" "}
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
