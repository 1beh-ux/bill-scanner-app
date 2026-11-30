"use client";

import { useState } from "react";

// Drag & drop between lists (2026-11-30): cards between the page's 3 columns, blocks in Pohledy, fields between
// sections. While dragging, a dashed box shows exactly where the item lands before it's released. Off (editing
// false) the lists just render. Keyboard / touch: the ↑ ↓ ← → buttons the caller adds stay the fallback.
export type DragList = { id: string; title?: React.ReactNode; items: { id: string; node: React.ReactNode }[] };

export default function DragColumns({ lists, editing, onMove, className, listClassName, empty }: { lists: DragList[]; editing: boolean; onMove: (itemId: string, toList: string, toIndex: number) => void; className?: string; listClassName?: string; empty?: React.ReactNode }) {
  const [drag, setDrag] = useState<string | null>(null);
  const [at, setAt] = useState<{ list: string; index: number } | null>(null);
  const place = <div className="my-1 h-10 rounded-lg border-2 border-dashed border-ember bg-ember/10" aria-hidden="true" />;
  const end = () => (setDrag(null), setAt(null));
  return (
    <div className={className}>
      {lists.map((l) => (
        <div
          key={l.id}
          className={"flex min-w-0 flex-col gap-4 " + (listClassName ?? "") + (editing ? " min-h-24 rounded-lg border border-dashed border-mist p-2" : "")}
          onDragOver={(e) => {
            if (!drag) return;
            e.preventDefault();
            if (!at || at.list !== l.id) setAt({ list: l.id, index: l.items.length });
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (drag && at) onMove(drag, at.list, at.index);
            end();
          }}
        >
          {l.title}
          {l.items.map((it, i) => (
            <div key={it.id}>
              {drag && at?.list === l.id && at.index === i && place}
              <div
                draggable={editing}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  setDrag(it.id);
                }}
                onDragEnd={end}
                onDragOver={(e) => {
                  if (!drag) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const r = e.currentTarget.getBoundingClientRect();
                  setAt({ list: l.id, index: e.clientY < r.top + r.height / 2 ? i : i + 1 });
                }}
                className={editing ? "cursor-grab rounded-lg ring-1 ring-mist " + (drag === it.id ? "opacity-40" : "") : ""}
              >
                {it.node}
              </div>
            </div>
          ))}
          {drag && at?.list === l.id && at.index === l.items.length && place}
          {!l.items.length && !drag && editing && empty}
        </div>
      ))}
    </div>
  );
}

/** The new order after a move: the item out of its list, into the target at the index (adjusted when it moved
 *  down within the same list). */
export function moveItem<T extends { id: string }>(lists: { id: string; items: T[] }[], itemId: string, toList: string, toIndex: number): { id: string; items: T[] }[] {
  const from = lists.find((l) => l.items.some((x) => x.id === itemId));
  if (!from) return lists;
  const item = from.items.find((x) => x.id === itemId)!;
  const fromIndex = from.items.indexOf(item);
  return lists.map((l) => {
    let items = l.items.filter((x) => x.id !== itemId);
    if (l.id === toList) {
      const idx = l.id === from.id && fromIndex < toIndex ? toIndex - 1 : toIndex;
      items = [...items.slice(0, idx), item, ...items.slice(idx)];
    }
    return { ...l, items };
  });
}
