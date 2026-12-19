"use client";

import { Fragment, useEffect, useState } from "react";

// Pošta / Šablony e-mailů (2026-11-29): a sub-menu by type and ONE template open at a time, instead of every editor
// one under another. The editors themselves are unchanged (EmailTemplateAdmin: attachments, CC, text versions).
// The open item is in the URL hash (#tpl-<id>), so old "#tpl-<purposeKey>" links still open the right template.
export type MenuItem = { id: string; group: string; label: string; note?: string; tone?: "own" | "muted"; content: React.ReactNode };

export default function TemplateMenu({ items, groups }: { items: MenuItem[]; groups: { id: string; label: string }[] }) {
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    const read = () => {
      const h = decodeURIComponent(window.location.hash.replace(/^#tpl-/, ""));
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (h && items.some((i) => i.id === h)) setOpen(h);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [items]);
  const current = items.find((i) => i.id === open) ?? items[0];
  const pick = (id: string) => {
    setOpen(id);
    history.replaceState(null, "", `${window.location.pathname}${window.location.search}#tpl-${encodeURIComponent(id)}`);
  };
  if (!current) return null;
  return (
    <div className="flex flex-wrap items-start gap-4">
      {/* Phones (2026-12-19): the sub-menu is a select; from md up the list. */}
      <select value={current.id} onChange={(e) => pick(e.target.value)} aria-label="Podnabídka" className="w-full rounded-lg border border-mist bg-paper px-3 py-2 text-[14px] text-ink md:hidden">
        {groups.map((g) => {
          const mine = items.filter((i) => i.group === g.id);
          if (!mine.length) return null;
          const options = mine.map((i) => (
            <option key={i.id} value={i.id}>
              {i.label}
            </option>
          ));
          return g.label ? (
            <optgroup key={g.id} label={g.label}>
              {options}
            </optgroup>
          ) : (
            <Fragment key={g.id}>{options}</Fragment>
          );
        })}
      </select>
      <nav aria-label="Šablony" className="hidden w-full min-w-0 flex-col gap-0.5 rounded-lg border border-mist bg-paper p-2 md:flex md:w-64 md:shrink-0">
        {groups.map((g) => {
          const mine = items.filter((i) => i.group === g.id);
          if (!mine.length) return null;
          return (
            <div key={g.id} className="flex flex-col gap-0.5">
              {g.label && <span className="px-2 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-secondary">{g.label}</span>}
              {mine.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => pick(i.id)}
                  aria-current={i.id === current.id ? "page" : undefined}
                  className={
                    "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] " +
                    (i.id === current.id ? "bg-ember font-medium text-white" : i.tone === "muted" ? "text-ink-secondary hover:bg-paper-2" : "text-ink hover:bg-paper-2")
                  }
                >
                  <span className="min-w-0 flex-1">{i.label}</span>
                  {i.note && <span className={"shrink-0 text-[11px] " + (i.id === current.id ? "text-white/85" : i.tone === "own" ? "text-ember" : "text-ink-secondary")}>{i.note}</span>}
                </button>
              ))}
            </div>
          );
        })}
      </nav>
      <div key={current.id} className="min-w-0 flex-[999_1_560px]">
        {current.content}
      </div>
    </div>
  );
}

/** The line above an editor: where the template comes from, where it's used, how often / when it was sent. */
export function UsageLine({ parts }: { parts: { label: string; value: React.ReactNode }[] }) {
  return (
    <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 rounded-lg bg-paper-2 px-3 py-2 text-[12.5px] text-ink-secondary">
      {parts.map((p) => (
        <span key={p.label}>
          <span className="font-medium text-ink">{p.label}:</span> {p.value}
        </span>
      ))}
    </div>
  );
}
