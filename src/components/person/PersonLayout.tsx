"use client";

import { useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { columnsOf, type BuiltinContext, type LayoutEntry, type ViewConfig } from "@/lib/person-view";

// The person page's 3 columns (2026-11-30): every card (each profile section, every block) where the view's layout
// puts it. "⇅ Upravit rozvržení" (admins) turns the page itself into the editor: drag whole cards (a section with
// its fields, or a block) between / within columns, and drag a field to another place or another section card -- a
// dashed box shows where it lands. One "Uložit" saves the cards' layout into the view (the same Pohledy na osobu
// shows) and the fields' order / sections into the organization's structure (the one everything uses).
export type LayoutGroup = { id: string; title: string; fields: { key: string; label: string; hidden?: boolean }[] };
type At = { kind: "card"; col: number; index: number } | { kind: "field"; group: string; index: number };

export default function PersonLayout({
  view,
  cards,
  titles,
  canEdit,
  onSave,
  groups = [],
  onSaveFields,
}: {
  view: ViewConfig & { base: BuiltinContext };
  cards: Record<string, React.ReactNode>;
  titles: Record<string, string>;
  canEdit: boolean;
  onSave: (layout: LayoutEntry[]) => Promise<boolean>;
  groups?: LayoutGroup[];
  onSaveFields?: (order: { key: string; section: string }[], sectionOrder: string[]) => Promise<boolean>;
}) {
  const { t } = useTranslations();
  const ids = Object.keys(cards).filter((k) => cards[k] != null);
  const [cols, setCols] = useState<string[][] | null>(null);
  const [fields, setFields] = useState<Record<string, string[]> | null>(null);
  const [drag, setDrag] = useState<{ kind: "card" | "field"; id: string } | null>(null);
  const [at, setAt] = useState<At | null>(null);
  const [saving, setSaving] = useState(false);
  const editing = !!cols;
  const shownCols = cols ?? columnsOf(view, ids);
  const labelOf = new Map(groups.flatMap((g) => g.fields.map((f) => [f.key, f])));

  function start() {
    setCols(columnsOf(view, ids));
    setFields(Object.fromEntries(groups.map((g) => [g.id, g.fields.map((f) => f.key)])));
  }
  const end = () => (setDrag(null), setAt(null));
  function drop() {
    if (!drag || !at || !cols || !fields) return end();
    if (drag.kind === "card" && at.kind === "card") {
      const fromCol = cols.findIndex((c) => c.includes(drag.id));
      const fromIdx = cols[fromCol].indexOf(drag.id);
      const next = cols.map((c) => c.filter((x) => x !== drag.id));
      const idx = fromCol === at.col && fromIdx < at.index ? at.index - 1 : at.index;
      next[at.col].splice(idx, 0, drag.id);
      setCols(next);
    }
    if (drag.kind === "field" && at.kind === "field") {
      const fromGroup = Object.keys(fields).find((g) => fields[g].includes(drag.id))!;
      const fromIdx = fields[fromGroup].indexOf(drag.id);
      const next = Object.fromEntries(Object.entries(fields).map(([g, l]) => [g, l.filter((x) => x !== drag.id)]));
      const idx = fromGroup === at.group && fromIdx < at.index ? at.index - 1 : at.index;
      next[at.group].splice(idx, 0, drag.id);
      setFields(next);
    }
    end();
  }
  async function save() {
    if (!cols || !fields) return;
    setSaving(true);
    let ok = await onSave(cols.flatMap((c, i) => c.map((id) => ({ id, column: (i + 1) as 1 | 2 | 3 }))));
    if (ok && onSaveFields && groups.length) {
      // The sections in the order their cards now stand (column by column), the fields as dragged.
      const sectionOrder = cols.flat().filter((id) => id.startsWith("group:")).map((id) => id.slice(6));
      const order = groups.flatMap((g) => (fields[g.id] ?? []).map((key) => ({ key, section: g.id.slice(6).replace(/^s:/, "") })));
      ok = await onSaveFields(order, sectionOrder.map((s) => s.replace(/^s:/, "")));
    }
    setSaving(false);
    if (ok) {
      setCols(null);
      setFields(null);
    }
  }
  const place = <div className="my-1 h-10 rounded-lg border-2 border-dashed border-ember bg-ember/10" aria-hidden="true" />;
  const fieldPlace = <div className="my-0.5 h-7 rounded border-2 border-dashed border-ember bg-ember/10" aria-hidden="true" />;

  // A card in the editor: its name, and a section's fields as draggable rows.
  const editorCard = (id: string) => {
    const g = groups.find((x) => x.id === id);
    return (
      <div className="rounded-lg border border-mist bg-paper p-2">
        <div className="mb-1 flex items-center gap-1.5 text-[13px] font-semibold text-ink">
          <span aria-hidden="true" className="cursor-grab text-ink-secondary">⠿</span>
          {titles[id] ?? id}
        </div>
        {g && fields && (
          <div
            className="flex min-h-8 flex-col gap-1 rounded border border-dashed border-mist/70 p-1"
            onDragOver={(e) => {
              if (drag?.kind !== "field") return;
              e.preventDefault();
              e.stopPropagation();
              if (!(at?.kind === "field" && at.group === id)) setAt({ kind: "field", group: id, index: fields[id].length });
            }}
            onDrop={(e) => (e.preventDefault(), e.stopPropagation(), drop())}
          >
            {fields[id].map((key, i) => (
              <div key={key}>
                {drag?.kind === "field" && at?.kind === "field" && at.group === id && at.index === i && fieldPlace}
                <div
                  draggable
                  onDragStart={(e) => (e.stopPropagation(), (e.dataTransfer.effectAllowed = "move"), setDrag({ kind: "field", id: key }))}
                  onDragEnd={end}
                  onDragOver={(e) => {
                    if (drag?.kind !== "field") return;
                    e.preventDefault();
                    e.stopPropagation();
                    const r = e.currentTarget.getBoundingClientRect();
                    setAt({ kind: "field", group: id, index: e.clientY < r.top + r.height / 2 ? i : i + 1 });
                  }}
                  className={"cursor-grab rounded bg-paper-2 px-2 py-1 text-[12.5px] text-ink " + (drag?.id === key ? "opacity-40" : "")}
                >
                  ⠿ {labelOf.get(key)?.label ?? key}
                  {labelOf.get(key)?.hidden && <span className="ml-1 text-[11px] italic text-ink-secondary">({t("person.parentsDontSee")})</span>}
                </div>
              </div>
            ))}
            {drag?.kind === "field" && at?.kind === "field" && at.group === id && at.index === fields[id].length && fieldPlace}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {canEdit && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {editing ? (
            <>
              <span className="mr-auto text-[12.5px] text-ink-secondary">{t("person.layoutHint")}</span>
              <button type="button" onClick={save} disabled={saving} className="rounded-lg bg-ember px-3 py-1.5 text-[13px] font-medium text-white hover:bg-ember-hover disabled:opacity-50">
                {t("person.saveLayout")}
              </button>
              <button type="button" onClick={() => (setCols(null), setFields(null))} className="rounded-lg border border-mist px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2">
                {t("common.cancel")}
              </button>
            </>
          ) : (
            <button type="button" onClick={start} className="rounded-lg border border-mist px-2.5 py-1 text-[12.5px] text-ink hover:bg-paper-2">
              ⇅ {t("person.editLayout")}
            </button>
          )}
        </div>
      )}
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        {shownCols.map((col, ci) => (
          <div
            key={ci}
            className={"flex min-w-0 flex-col gap-4 " + (editing ? "min-h-24 rounded-lg border border-dashed border-mist p-2" : "")}
            onDragOver={(e) => {
              if (drag?.kind !== "card") return;
              e.preventDefault();
              if (!(at?.kind === "card" && at.col === ci)) setAt({ kind: "card", col: ci, index: col.length });
            }}
            onDrop={(e) => (e.preventDefault(), drop())}
          >
            {col
              .filter((id) => ids.includes(id))
              .map((id, i) => (
                <div key={id}>
                  {drag?.kind === "card" && at?.kind === "card" && at.col === ci && at.index === i && place}
                  {editing ? (
                    <div
                      draggable
                      onDragStart={(e) => ((e.dataTransfer.effectAllowed = "move"), setDrag({ kind: "card", id }))}
                      onDragEnd={end}
                      onDragOver={(e) => {
                        if (drag?.kind !== "card") return;
                        e.preventDefault();
                        e.stopPropagation();
                        const r = e.currentTarget.getBoundingClientRect();
                        setAt({ kind: "card", col: ci, index: e.clientY < r.top + r.height / 2 ? i : i + 1 });
                      }}
                      className={"cursor-grab " + (drag?.kind === "card" && drag.id === id ? "opacity-40" : "")}
                    >
                      {editorCard(id)}
                    </div>
                  ) : (
                    cards[id]
                  )}
                </div>
              ))}
            {drag?.kind === "card" && at?.kind === "card" && at.col === ci && at.index === col.filter((id) => ids.includes(id)).length && place}
            {editing && !col.length && !drag && <p className="py-6 text-center text-[12.5px] text-ink-secondary">{t("person.dropHere")}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}
