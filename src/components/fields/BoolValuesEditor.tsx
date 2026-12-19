"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { readBooleanMapping, toBoolean } from "@/lib/participant-fields";

// Pole → a yes/no field of the selected event (2026-12-19, moved here from Nastavení akce → Pole akce): which of the
// values the participants actually have (e.g. imported "jo", "x", "nechce") mean Ano / Ne. Saving also rewrites the
// stored values to true / false -- the same call the old event screen made (participant-fields PATCH).
type Row = { raw: string; choice: "true" | "false" | "" };

export default function BoolValuesEditor({ eventId, fieldKey }: { eventId: string; fieldKey: string }) {
  const { t } = useTranslations();
  const [field, setField] = useState<{ id: string; options: unknown } | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    Promise.all([
      fetch(`/api/events/${eventId}/participant-fields?all=true`).then((r) => (r.ok ? r.json() : [])),
      fetch(`/api/events/${eventId}/participants`).then((r) => (r.ok ? r.json() : [])),
    ])
      .then(([fields, people]: [{ id: string; key: string; options: unknown }[], { customFieldValues: Record<string, string> | null }[]]) => {
        const f = fields.find((x) => x.key === fieldKey) ?? null;
        setField(f && { id: f.id, options: f.options });
        const found = new Map<string, string>();
        for (const p of people) {
          const raw = (p.customFieldValues?.[fieldKey] ?? "").trim();
          if (raw && !found.has(raw.toLowerCase())) found.set(raw.toLowerCase(), raw);
        }
        // "true" / "false" are already clean; only the other values need a decision.
        setRows([...found.values()].filter((v) => !["true", "false"].includes(v.toLowerCase())).sort((a, b) => a.localeCompare(b, "cs")).map((raw) => ({ raw, choice: f ? (toBoolean(raw, f.options) ?? "") : "" })));
      })
      .catch(() => setRows([]));
  }, [eventId, fieldKey, reload]);

  if (!field || rows === null) return null;

  async function save() {
    const current = readBooleanMapping(field!.options);
    const decided = new Set(rows!.map((v) => v.raw.toLowerCase()));
    const keep = (list: string[]) => list.filter((v) => !decided.has(v));
    const options = {
      trueValues: [...keep(current.trueValues), ...rows!.filter((v) => v.choice === "true").map((v) => v.raw.toLowerCase())],
      falseValues: [...keep(current.falseValues), ...rows!.filter((v) => v.choice === "false").map((v) => v.raw.toLowerCase())],
    };
    setSaving(true);
    const res = await fetch(`/api/events/${eventId}/participant-fields/${field!.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ options, applyBooleanMapping: true }) });
    setSaving(false);
    setNote(t(res.ok ? "participantFieldAdmin.boolValuesSaved" : "listTemplateAdmin.errorSaveFailed"));
    if (res.ok) setReload((n) => n + 1);
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-mist p-2 text-[12px] text-ink-secondary">
      <p className="font-medium text-ink">{t("participantFieldAdmin.boolValuesTitle")}</p>
      {rows.length === 0 ? (
        <p>{t("participantFieldAdmin.boolValuesNone")}</p>
      ) : (
        rows.map((v) => (
          <label key={v.raw} className="flex items-center gap-2">
            <span className="min-w-[120px] font-mono text-ink">{v.raw}</span>
            <select value={v.choice} onChange={(e) => setRows(rows.map((x) => (x.raw === v.raw ? { ...x, choice: e.target.value as Row["choice"] } : x)))} className="rounded border border-mist bg-paper px-2 py-0.5 text-ink">
              <option value="true">{t("participantFieldAdmin.boolYes")}</option>
              <option value="false">{t("participantFieldAdmin.boolNo")}</option>
              <option value="">{t("participantFieldAdmin.boolUnknown")}</option>
            </select>
          </label>
        ))
      )}
      <p>{t("participantFieldAdmin.boolValuesHint")}</p>
      <div className="flex items-center gap-2">
        <button type="button" onClick={save} disabled={saving || rows.length === 0} className="rounded border border-mist px-2 py-0.5 text-ink hover:bg-paper-2 disabled:opacity-40">
          {saving ? t("common.loading") : t("participantFieldAdmin.boolValuesSave")}
        </button>
        {note && <span>{note}</span>}
      </div>
    </div>
  );
}
