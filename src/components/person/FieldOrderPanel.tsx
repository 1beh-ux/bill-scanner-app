"use client";

import { useState } from "react";
import { useTranslations } from "@/lib/i18n";
import DragColumns, { moveItem, type DragList } from "@/components/person/DragColumns";
import { groupFields, structureOf, type GField, type StructSection } from "@/components/person/ProfileGroups";
import { saveFieldOrder } from "@/components/person/save-field-order";

// "⇅ Pořadí polí a sekcí" (2026-11-30, the one field structure): drag fields within / between sections and drag the
// sections (Základní, Podrobné and the own ones) into their order -- a dashed box shows where it lands. A field takes
// its new section's level. Saved to the organization's settings: the one order everything uses (person page,
// Pohledy na osobu, the parent portal, exports).
export default function FieldOrderPanel({ fields, sections, onDone }: { fields: GField[]; sections: StructSection[]; onDone: (saved: boolean) => void }) {
  const { t } = useTranslations();
  const own = fields.filter((f) => !f.builtin);
  const structure = structureOf(sections, t);
  const [lists, setLists] = useState(groupFields(own, structure, t).map((g) => ({ id: g.id, title: g.title, items: g.items.map((f) => ({ id: f.key })) })));
  const [secs, setSecs] = useState(structure.map((s) => ({ id: s.key })));
  const [saving, setSaving] = useState(false);
  const labelOf = (k: string) => own.find((f) => f.key === k)?.label ?? k;
  const secOf = (k: string) => structure.find((s) => s.key === k)!;
  const listId = (k: string) => (k === "basic" || k === "detailed" ? k : `s:${k}`);
  const ordered = secs.map((s) => lists.find((l) => l.id === listId(s.id))!).filter(Boolean);
  const dragLists: DragList[] = ordered.map((l) => ({
    id: l.id,
    title: <h3 className="text-[12.5px] font-semibold uppercase tracking-wide text-ink-secondary">{l.title}</h3>,
    items: l.items.map((x) => ({
      id: x.id,
      node: (
        <div className="rounded-lg bg-paper px-2.5 py-1.5 text-[13px] text-ink [overflow-wrap:anywhere]">
          ⠿ {labelOf(x.id)}
          {own.find((f) => f.key === x.id)?.portalAccess === "hidden" && <span className="ml-1 text-[11px] italic text-ink-secondary">({t("person.parentsDontSee")})</span>}
        </div>
      ),
    })),
  }));
  async function save() {
    setSaving(true);
    const order = ordered.flatMap((l) => l.items.map((x) => ({ key: x.id, section: l.id.startsWith("s:") ? l.id.slice(2) : l.id })));
    const ok = await saveFieldOrder(order, secs.map((s) => secOf(s.id)), own);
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
      <div className="flex flex-col gap-1">
        <span className="text-[12px] text-ink-secondary">{t("person.sectionOrder")}</span>
        <DragColumns
          lists={[{ id: "secs", items: secs.map((s) => ({ id: s.id, node: <div className="rounded-lg bg-paper-2 px-2.5 py-1.5 text-[13px]">⠿ {secOf(s.id).label}</div> })) }]}
          editing
          className="max-w-md"
          onMove={(id, _to, index) => setSecs(moveItem([{ id: "secs", items: secs }], id, "secs", index)[0].items)}
        />
      </div>
      <DragColumns lists={dragLists} editing className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3" onMove={(id, to, index) => setLists(moveItem(lists, id, to, index) as typeof lists)} />
    </section>
  );
}
