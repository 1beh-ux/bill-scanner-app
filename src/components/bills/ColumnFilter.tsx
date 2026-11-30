"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ListFilter } from "lucide-react";

// Excel-like column filter (bill list): the column's values with checkboxes, a search box and
// "(Vybrat vše)". selected = null -> no filter (everything shown). Ticking only changes a draft;
// "Použít" applies it (so "deselect all, then tick one" works), "Zrušit" / clicking away drops it.
type T = (key: string, vars?: Record<string, string>) => string;

const fold = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// label (2026-11-30, Pole): how a stored value reads (e.g. "1" → Ano); absent = the value itself.
export default function ColumnFilter({ values, selected, onChange, t, label }: { values: { value: string; count: number }[]; selected: Set<string> | null; onChange: (next: Set<string> | null) => void; t: T; label?: (v: string) => string }) {
  // Fixed position under the button: the table scrolls sideways (overflow-x) and would clip it.
  const [open, setOpen] = useState<{ top: number; left: number } | null>(null);
  const [search, setSearch] = useState("");
  // The selection being edited while the list is open (null = everything).
  const [draft, setDraft] = useState<Set<string> | null>(selected);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(null);
    };
    const away = () => setOpen(null);
    document.addEventListener("mousedown", close);
    window.addEventListener("resize", away);
    window.addEventListener("scroll", away);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("resize", away);
      window.removeEventListener("scroll", away);
    };
  }, [open]);

  const shown = useMemo(() => (search.trim() ? values.filter((v) => fold(label ? label(v.value) : v.value).includes(fold(search.trim()))) : values), [values, search, label]);
  const isOn = (v: string) => !draft || draft.has(v);
  const allShownOn = shown.every((v) => isOn(v.value));
  const active = selected !== null;
  const noneOn = !!draft && !values.some((v) => draft.has(v.value));

  // A full selection is no filter at all.
  const edit = (next: Set<string>) => setDraft(values.every((v) => next.has(v.value)) ? null : next);
  const toggle = (v: string) => {
    const next = new Set(draft ?? values.map((x) => x.value));
    if (next.has(v)) next.delete(v);
    else next.add(v);
    edit(next);
  };
  const toggleAllShown = () => {
    const next = new Set(draft ?? values.map((x) => x.value));
    for (const v of shown) {
      if (allShownOn) next.delete(v.value);
      else next.add(v.value);
    }
    edit(next);
  };
  const apply = () => {
    onChange(draft);
    setOpen(null);
  };

  return (
    <div ref={box} className="relative inline-block">
      <button
        type="button"
        onClick={(e) => {
          if (open) return setOpen(null);
          setDraft(selected);
          setSearch("");
          const r = e.currentTarget.getBoundingClientRect();
          setOpen({ top: r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - 272)) });
        }}
        aria-label={t("billFilter.button")}
        title={t("billFilter.button")}
        className={"ml-1 rounded p-0.5 align-middle " + (active ? "bg-ember text-white" : "text-ink-secondary hover:bg-paper-2 hover:text-ink")}
      >
        <ListFilter size={13} aria-hidden="true" />
      </button>
      {open && (
        <div style={{ top: open.top, left: open.left }} className="fixed z-40 flex w-64 flex-col gap-2 rounded-lg border border-mist bg-paper-2 p-2 text-[13px] font-normal text-ink shadow-lg">
          <input
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !noneOn) apply();
              if (e.key === "Escape") setOpen(null);
            }}
            placeholder={t("billFilter.search")}
            className="rounded border border-mist bg-paper px-2 py-1 text-[13px]"
          />
          <label className="flex items-center gap-2 border-b border-mist pb-1 font-medium">
            <input type="checkbox" checked={allShownOn} onChange={toggleAllShown} />
            {search.trim() ? t("billFilter.selectAllShown") : t("billFilter.selectAll")}
          </label>
          <ul className="scrollbar-app max-h-64 overflow-y-auto">
            {shown.map((v) => (
              <li key={v.value}>
                <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-paper">
                  <input type="checkbox" checked={isOn(v.value)} onChange={() => toggle(v.value)} />
                  <span className="flex-1 [overflow-wrap:anywhere]">{label ? label(v.value) : v.value}</span>
                  <span className="text-[11px] text-ink-secondary">{v.count}</span>
                </label>
              </li>
            ))}
            {shown.length === 0 && <li className="px-1 text-ink-secondary">{t("billFilter.noValues")}</li>}
          </ul>
          <div className="flex items-center gap-2 border-t border-mist pt-2">
            <button type="button" onClick={apply} disabled={noneOn} title={noneOn ? t("billFilter.pickOne") : undefined} className="rounded bg-ember px-2.5 py-1 font-medium text-white hover:bg-ember-hover disabled:opacity-50">
              {t("billFilter.apply")}
            </button>
            <button type="button" onClick={() => setOpen(null)} className="rounded px-2 py-1 text-ink-secondary hover:bg-paper hover:text-ink">
              {t("billFilter.cancel")}
            </button>
            {active && (
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  setOpen(null);
                }}
                className="ml-auto text-ember hover:underline"
              >
                {t("billFilter.clear")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
