"use client";

import { useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { columnsOf, type BuiltinContext, type LayoutEntry, type ViewConfig } from "@/lib/person-view";
import DragColumns, { moveItem, type DragList } from "@/components/person/DragColumns";

// The person page's 3 columns (2026-11-30): every card (each profile section, every block) where the view's
// layout puts it. "⇅ Upravit rozvržení" (admins): drag cards between / within the columns -- a dashed box shows
// where a card lands -- and save; that writes the same layout Pohledy na osobu shows (one source of truth).
export default function PersonLayout({ view, cards, titles, canEdit, onSave }: { view: ViewConfig & { base: BuiltinContext }; cards: Record<string, React.ReactNode>; titles: Record<string, string>; canEdit: boolean; onSave: (layout: LayoutEntry[]) => Promise<boolean> }) {
  const { t } = useTranslations();
  const ids = Object.keys(cards).filter((k) => cards[k] != null);
  const [draft, setDraft] = useState<string[][] | null>(null);
  const [saving, setSaving] = useState(false);
  const cols = draft ?? columnsOf(view, ids);
  const lists: DragList[] = cols.map((c, i) => ({
    id: String(i + 1),
    items: c.filter((id) => ids.includes(id)).map((id) => ({
      id,
      node: draft ? <div className="rounded-lg bg-paper px-3 py-2 text-[13px] font-medium text-ink">⠿ {titles[id] ?? id}</div> : cards[id],
    })),
  }));
  async function save() {
    if (!draft) return;
    setSaving(true);
    const ok = await onSave(draft.flatMap((c, i) => c.map((id) => ({ id, column: (i + 1) as 1 | 2 | 3 }))));
    setSaving(false);
    if (ok) setDraft(null);
  }
  return (
    <div className="flex flex-col gap-3">
      {canEdit && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {draft ? (
            <>
              <span className="mr-auto text-[12.5px] text-ink-secondary">{t("person.layoutHint")}</span>
              <button type="button" onClick={save} disabled={saving} className="rounded-lg bg-ember px-3 py-1.5 text-[13px] font-medium text-white hover:bg-ember-hover disabled:opacity-50">
                {t("person.saveLayout")}
              </button>
              <button type="button" onClick={() => setDraft(null)} className="rounded-lg border border-mist px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2">
                {t("common.cancel")}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setDraft(columnsOf(view, ids))} className="rounded-lg border border-mist px-2.5 py-1 text-[12.5px] text-ink hover:bg-paper-2">
              ⇅ {t("person.editLayout")}
            </button>
          )}
        </div>
      )}
      <DragColumns
        lists={lists}
        editing={!!draft}
        className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3"
        empty={<p className="py-6 text-center text-[12.5px] text-ink-secondary">{t("person.dropHere")}</p>}
        onMove={(id, to, index) => setDraft(moveItem(lists.map((l) => ({ id: l.id, items: l.items.map((x) => ({ id: x.id })) })), id, to, index).map((l) => l.items.map((x) => x.id)))}
      />
    </div>
  );
}
