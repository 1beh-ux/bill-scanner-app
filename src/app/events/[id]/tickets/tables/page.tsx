"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "@/lib/i18n";

// Vstupenky → Stoly (2026-12-22): the tables with the orders sitting at them, the orders still without a table,
// "Rozsadit automaticky" (seats those, the ones already seated stay) and moving an order to another table.
// Seat wishes come in the order's note. Print = the browser's print of this page.
type Seat = { orderId: string; number: number; buyerName: string; paid: boolean; note: string | null; places: number };
type View = { tables: { count: number; size: number; list: { no: number; orders: Seat[] }[] } | null; unseated: Seat[] };

const btn = "rounded-lg border border-mist bg-paper px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2 disabled:opacity-50";

export default function TablesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t } = useTranslations();
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The order being moved: its id, picked by clicking it.
  const [moving, setMoving] = useState<Seat | null>(null);

  useEffect(() => {
    fetch(`/api/events/${id}/tickets/tables`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setView)
      .catch(() => setView(null));
  }, [id]);

  async function post(body: object) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const r = await fetch(`/api/events/${id}/tickets/tables`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) return setError(t(d.error === "no_room" ? "ticketTables.noRoom" : "ticketTables.failed"));
    setView(d);
    setMoving(null);
    if (typeof d.sent === "number") setNotice(t("ticketTables.sentResult", { sent: String(d.sent), failed: String(d.failed) }));
  }

  function sendAll() {
    const paid = new Set(view!.tables!.list.flatMap((x) => x.orders.filter((o) => o.paid).map((o) => o.orderId))).size;
    if (!paid) return setError(t("ticketTables.nobodyToSend"));
    if (confirm(t("ticketTables.confirmSend", { n: String(paid) }))) post({ action: "send" });
  }

  if (!view) return <div className="p-8 text-[14px] text-ink-secondary">{t("common.loading")}</div>;
  if (!view.tables)
    return (
      <div className="w-full p-4 md:p-8">
        <p className="text-[14px] text-ink-secondary">
          {t("ticketTables.none")}{" "}
          <Link href={`/events/${id}?tab=prodej#tpl-stoly`} className="text-ember hover:underline">{t("ticketTables.setUp")}</Link>
        </p>
      </div>
    );

  const { size, list } = view.tables;
  const taken = (no: number) => list[no - 1].orders.reduce((a, o) => a + o.places, 0);
  const seatedPlaces = list.reduce((a, x) => a + taken(x.no), 0);
  const chip = (o: Seat) => (
    <button
      key={o.orderId}
      type="button"
      onClick={() => setMoving(moving?.orderId === o.orderId ? null : o)}
      className={"flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1 text-left text-[13px] print:px-0 " + (moving?.orderId === o.orderId ? "bg-ember/15 ring-1 ring-ember" : "hover:bg-paper-2")}
    >
      <span className="min-w-0">
        <span className="font-medium text-ink">#{o.number} {o.buyerName}</span>
        {!o.paid && <span className="ml-1 text-[11px] text-amber-700">{t("ticketTables.unpaid")}</span>}
        {o.note && <span className="block truncate text-[11.5px] text-ink-secondary" title={o.note}>„{o.note}“</span>}
      </span>
      <span className="shrink-0 text-ink-secondary">{t("ticketTables.places", { n: String(o.places) })}</span>
    </button>
  );

  return (
    <div className="w-full p-4 md:p-8">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <Link href={`/events/${id}/tickets`} className="text-[13px] text-ink-secondary hover:text-ink">← {t("tickets.title")}</Link>
          <h1 className="mt-1 text-[22px] font-semibold text-ink">{t("ticketTables.title")}</h1>
          <p className="text-[13px] text-ink-secondary">{t("ticketTables.summary", { seated: String(seatedPlaces), all: String(list.length * size), waiting: String(view.unseated.reduce((a, o) => a + o.places, 0)) })}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => post({ action: "seat" })} disabled={busy || !view.unseated.length} className={btn}>{t("ticketTables.autoSeat")}</button>
          <button onClick={sendAll} disabled={busy} className={btn}>{t("ticketTables.send")}</button>
          <button onClick={() => window.print()} className={btn}>{t("ticketTables.print")}</button>
        </div>
      </div>
      <h1 className="mb-3 hidden text-[20px] font-semibold print:block">{t("ticketTables.title")}</h1>

      {error && <p className="mb-3 text-[13px] text-red-600 print:hidden">{error}</p>}
      {notice && <p className="mb-3 text-[13px] text-pine print:hidden">{notice}</p>}
      {moving && <p className="mb-3 rounded-lg bg-ember/10 px-3 py-2 text-[13px] text-ink print:hidden">{t("ticketTables.moveHint", { order: `#${moving.number} ${moving.buyerName}`, n: String(moving.places) })}</p>}

      {view.unseated.length > 0 && (
        <section className="mb-5 rounded-xl border border-amber-300 bg-amber-50/60 p-3 print:hidden">
          <h2 className="mb-1 text-[14px] font-semibold text-ink">{t("ticketTables.unseated")}</h2>
          <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">{view.unseated.map(chip)}</div>
        </section>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 print:grid-cols-2">
        {list.map((tb) => {
          const free = size - taken(tb.no);
          const fits = !!moving && !tb.orders.some((o) => o.orderId === moving.orderId) && moving.places <= free;
          return (
            <section key={tb.no} className={"flex flex-col rounded-xl border p-3 break-inside-avoid " + (fits ? "border-ember" : "border-mist")}>
              <div className="mb-1 flex items-baseline justify-between">
                <h2 className="text-[16px] font-semibold text-ink">{t("ticketTables.table", { no: String(tb.no) })}</h2>
                <span className={"text-[12px] " + (free ? "text-ink-secondary" : "text-pine")}>{free ? t("ticketTables.free", { n: String(free), size: String(size) }) : t("ticketTables.full")}</span>
              </div>
              {/* Places as dots: filled = taken. */}
              <div className="mb-2 flex gap-1 print:hidden" aria-hidden="true">
                {Array.from({ length: size }, (_, i) => <span key={i} className={"h-2 flex-1 rounded-full " + (i < size - free ? "bg-ink" : "bg-mist")} />)}
              </div>
              <div className="flex flex-col gap-0.5">{tb.orders.map(chip)}</div>
              {fits && (
                <button onClick={() => post({ action: "move", orderId: moving!.orderId, table: tb.no })} disabled={busy} className="mt-2 rounded-lg bg-ember px-3 py-1.5 text-[13px] font-medium text-white hover:bg-ember-hover disabled:opacity-50 print:hidden">
                  {t("ticketTables.moveHere")}
                </button>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
