"use client";

import { useState } from "react";
import { useTranslations } from "@/lib/i18n";
import DragColumns, { moveItem, type DragList } from "@/components/person/DragColumns";
import { groupFields, type GField } from "@/components/person/ProfileGroups";
import { saveFieldOrder } from "@/components/person/save-field-order";

// "⇅ Pořadí polí a sekcí" (2026-11-30): drag fields within / between sections and drag the own sections into their
// order -- a dashed box shows where it lands. Saved to the organization's field settings, the one order everything
// uses (person page, Pohledy na osobu, the parent portal). Interní (hidden from parents) is set by the field's
// portal access, so it isn't a drop target here.
export default function FieldOrderPanel({ fields, sections, onDone }: { fields: GField[]; sections: { key: string; label: string }[]; onDone: (saved: boolean) => void }) {
  const { t } = useTranslations();
  const own = fields.filter((f) => !f.builtin);
  const initial = groupFields(own, sections, t).filter((g) => g.id !== "internal");
  const [lists, setLists] = useState(initial.map((g) => ({ id: g.id, title: g.title, items: g.items.map((f) => ({ id: f.key })) })));
  const [secs, setSecs] = useState(sections.map((s) => ({ id: s.key })));
  const [saving, setSaving] = useState(false);
  const labelOf = (k: string) => own.find((f) => f.key === k)?.label ?? k;
  const secLabel = (k: string) => sections.find((s) => s.key === k)?.label ?? k;
  const ordered = [...lists.filter((l) => !l.id.startsWith("s:")), ...secs.map((s) => lists.find((l) => l.id === `s:${s.id}`)!).filter(Boolean)];
  const dragLists: DragList[] = ordered.map((l) => ({
    id: l.id,
    title: <h3 className="text-[12.5px] font-semibold uppercase tracking-wide text-ink-secondary">{l.title}</h3>,
    items: l.items.map((x) => ({ id: x.id, node: <div className="rounded-lg bg-paper px-2.5 py-1.5 text-[13px] text-ink [overflow-wrap:anywhere]">⠿ {labelOf(x.id)}</div> })),
  }));
  async function save() {
    setSaving(true);
    const order = ordered.flatMap((l) =>
      l.items.map((x) => ({ key: x.id, section: l.id.startsWith("s:") ? l.id.slice(2) : null, level: (l.id === "detailed" ? "detailed" : l.id === "basic" ? "basic" : (own.find((f) => f.key === x.id)?.level === "detailed" ? "detailed" : "basic")) as "basic" | "detailed" }))
    );
    const internal = own.filter((f) => f.portalAccess === "hidden").map((f) => ({ key: f.key, section: f.profileSection ?? null, level: (f.level === "detailed" ? "detailed" : "basic") as "basic" | "detailed" }));
    const ok = await saveFieldOrder([...order, ...internal], secs.map((s) => s.id), own, sections);
    setSaving(false);
    onDone(ok);
  }
  return (
    <section className="flex flex-col gap-3 rounded-lg border-2 border-ember bg-paper p-3">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-[14px] text-ink">{t("person.reorder")}</strong>
        <span className="mr-auto text-[12.5px] text-ink-secondary">{t("person.reorderHint")}</span>
        <button type="button" onClick={save} disabled={saving} className="rounded-lg bg-ember px-3 py-1.5 text-[13px] font-medium text-white hover:bg-ember-hover disabled:opacity-50">
          {t("person.saveOrder")}
        </button>
        <button type="button" onClick={() => onDone(false)} className="rounded-lg border border-mist px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2">
          {t("common.cancel")}
        </button>
      </div>
      {secs.length > 1 && (
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-ink-secondary">{t("person.sectionOrder")}</span>
          <DragColumns
            lists={[{ id: "secs", items: secs.map((s) => ({ id: s.id, node: <div className="rounded-lg bg-paper-2 px-2.5 py-1.5 text-[13px]">⠿ {secLabel(s.id)}</div> })) }]}
            editing
            onMove={(id, _to, index) => setSecs(moveItem([{ id: "secs", items: secs }], id, "secs", index)[0].items)}
          />
        </div>
      )}
      <DragColumns lists={dragLists} editing className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3" onMove={(id, to, index) => setLists(moveItem(lists, id, to, index) as typeof lists)} />
    </section>
  );
}
