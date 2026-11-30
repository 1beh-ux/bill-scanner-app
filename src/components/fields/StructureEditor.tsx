"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { useConfirm } from "@/components/ConfirmDialog";
import DragColumns, { moveItem } from "@/components/person/DragColumns";

// Pole → Struktura (2026-11-30, the one field structure): the ONE place where the sections are defined -- Základní,
// Podrobné and the own ones (e.g. "Podrobné údaje - zdravotní", "Interní"), their order (drag; a dashed box shows
// where it lands), names and level (when the portal asks for the fields: at registration / later). Every field sits
// in one section (set on the field); whether parents see it is the field's own setting, not a section.
type Sec = { key: string; label: string; level: "basic" | "detailed"; builtin?: boolean };
type FieldRow = { key: string; level: string | null; profileSection: string | null };
const inp = "rounded-lg border border-mist bg-paper-2 px-2 py-1 text-[13px] text-ink";
const btn = "rounded-lg border border-mist px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2 disabled:opacity-50";

export default function StructureEditor({ fields, onSaved }: { fields: FieldRow[]; onSaved: () => void }) {
  const { t } = useTranslations();
  const confirm = useConfirm();
  const [secs, setSecs] = useState<Sec[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/organizations/profile-sections").then((r) => (r.ok ? r.json() : null)).then((d) => d && setSecs(d.structure)).catch(() => {});
  }, []);
  if (!secs) return null;
  const countOf = (s: Sec) => fields.filter((f) => (s.builtin ? !(f.profileSection && secs.some((x) => !x.builtin && x.key === f.profileSection)) && (f.level === "detailed" ? "detailed" : "basic") === s.key : f.profileSection === s.key)).length;
  const patch = (key: string, p: Partial<Sec>) => (setSecs(secs.map((s) => (s.key === key ? { ...s, ...p } : s))), setMessage(null));
  async function remove(s: Sec) {
    const n = countOf(s);
    if (n && !(await confirm({ message: t("structure.deleteConfirm", { name: s.label, n: String(n) }), danger: true }))) return;
    setSecs(secs!.filter((x) => x.key !== s.key));
  }
  async function save() {
    setSaving(true);
    const res = await fetch("/api/organizations/profile-sections", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ structure: secs }) }).catch(() => null);
    setSaving(false);
    if (res?.ok) {
      setSecs((await res.json()).structure);
      setMessage(t("viewSettings.saved"));
      onSaved();
    } else setMessage(t("viewSettings.failed"));
  }
  return (
    <section className="flex max-w-3xl flex-col gap-3">
      <div>
        <h2 className="text-[16px] font-semibold text-ink">{t("structure.title")}</h2>
        <p className="text-[13px] text-ink-secondary">{t("structure.hint")}</p>
      </div>
      <DragColumns
        editing
        lists={[
          {
            id: "s",
            items: secs.map((s) => ({
              id: s.key,
              node: (
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-paper px-2 py-1.5 text-[13px]">
                  <span aria-hidden="true" className="cursor-grab text-ink-secondary">⠿</span>
                  <input value={s.label} onChange={(e) => patch(s.key, { label: e.target.value })} aria-label={t("structure.name")} className={inp + " min-w-0 flex-1"} />
                  {s.builtin ? (
                    <span className="rounded bg-paper-2 px-2 py-1 text-[12px] text-ink-secondary">{t(`structure.level.${s.level}`)}</span>
                  ) : (
                    <select value={s.level} onChange={(e) => patch(s.key, { level: e.target.value as Sec["level"] })} aria-label={t("structure.levelLabel")} className={inp}>
                      <option value="basic">{t("structure.level.basic")}</option>
                      <option value="detailed">{t("structure.level.detailed")}</option>
                    </select>
                  )}
                  <span className="w-16 text-right text-[12px] text-ink-secondary">{t("structure.fieldCount", { n: String(countOf(s)) })}</span>
                  {!s.builtin && (
                    <button type="button" onClick={() => remove(s)} aria-label={t("common.delete")} className="px-1 text-red-600">
                      ×
                    </button>
                  )}
                </div>
              ),
            })),
          },
        ]}
        onMove={(id, _to, index) => setSecs(moveItem([{ id: "s", items: secs.map((s) => ({ ...s, id: s.key })) }], id, "s", index)[0].items.map(({ id: _id, ...s }) => (void _id, s)))}
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setSecs([...secs, { key: `s${Math.random().toString(36).slice(2, 9)}`, label: t("structure.newSection"), level: "detailed" }])} className={btn}>
          + {t("structure.add")}
        </button>
        <button type="button" onClick={save} disabled={saving || secs.some((s) => !s.label.trim())} className="rounded-lg bg-ember px-3 py-1.5 text-[13px] font-medium text-white hover:bg-ember-hover disabled:opacity-50">
          {t("common.save")}
        </button>
        {message && <span className="self-center text-[13px] text-ink">{message}</span>}
      </div>
      <p className="text-[12px] text-ink-secondary">{t("structure.where")}</p>
    </section>
  );
}
