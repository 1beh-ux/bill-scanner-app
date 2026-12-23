// Veřejná akce -- ticket sales (docs/public-event-tickets-spec.md). Pure: no DB, no Node-only
// imports, so the order form, the settings and the self-check (src/lib/tickets.check.ts) use it too.
// Price types are the event's price rules categories (src/lib/price-rules.ts) with an optional
// capacity; the rest of the setup is Event.ticketSettings.
import type { PriceRules } from "@/lib/price-rules";

export type TicketSettings = {
  // Most tickets one order may have.
  maxPerOrder: number;
  // All price types together; null = only the per-type limits.
  totalCapacity: number | null;
  // Digits the variable symbol starts with; the order number (4 digits) follows.
  vsPrefix: string;
  // Google Doc the ticket is made from (logo, fonts, design); null = the markdown template.
  docTemplate: string | null;
  // Show "zbývá N" next to each price type (sold out is shown either way).
  showLeft: boolean;
  // The event's own wording of the public form texts (TICKET_TEXT_KEYS, without "ticketForm."); missing = default.
  texts: Record<string, string>;
  // Unpaid orders (2026-12-18): the reminder e-mail N days after ordering, cancel after M days; null = never.
  remindAfterDays: number | null;
  cancelAfterDays: number | null;
  // The orders list's columns in order (2026-12-18, Sloupce); null = the default ones.
  listColumns: string[] | null;
  // Copies for the organizers (2026-12-18): their addresses, and per ticket e-mail (purpose key) the same e-mail
  // ("copy") or a short notification ("notice"); a key missing = no copy.
  organizerEmails: string[];
  organizerCopy: Record<string, "copy" | "notice">;
  // Tables (2026-12-22): `count` numbered tables of `size` places; tickets of the price types in `types` are places at
  // a table -- one shared pool of count × size, each such ticket gets a table number (seatOrder). null = no tables.
  tables: TableSetup | null;
};
// own: smaller groups get a table of their own while fewer than `own` tables are taken, then they are seated
// together with others (null = together right away).
export type TableSetup = { count: number; size: number; types: string[]; own: number | null };

// Public ticket form texts an event may reword (Nastavení akce -> Vstupenky -> Texty na webu), in screen order.
export const TICKET_TEXT_KEYS = [
  "kicker", "salesUntil", "ticketsTitle", "total", "maxHint", "name", "email", "phone", "note", "submit", "soldOut", "notReady", "tablesInfo", "tablesInfoShared",
  "doneTitle", "payHint", "emailHint", "checkPayment", "checkHint", "paidNow", "doneFree",
] as const;
export const TICKET_TEXT_MAX = 1000;

/** The translator with an event's own texts on top ({var}s filled in the same way). */
export function withTicketTexts(t: (key: string, vars?: Record<string, string>) => string, texts: Record<string, string> | undefined) {
  return (key: string, vars?: Record<string, string>) => {
    const own = key.startsWith("ticketForm.") ? texts?.[key.slice("ticketForm.".length)] : undefined;
    if (!own) return t(key, vars);
    let s = own;
    for (const [k, v] of Object.entries(vars ?? {})) s = s.split(`{${k}}`).join(v);
    return s;
  };
}

function readTexts(raw: unknown): Record<string, string> {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const k of TICKET_TEXT_KEYS) if (typeof o[k] === "string" && (o[k] as string).trim()) out[k] = (o[k] as string).trim().slice(0, TICKET_TEXT_MAX);
  return out;
}

export type TicketType = { key: string; label: string; priceCzk: number; capacity: number | null };
export type OrderItem = { key: string; label: string; priceCzk: number; count: number };
export type CleanOrder = { buyerName: string; email: string; phone: string | null; note: string; items: OrderItem[]; totalCzk: number };

export const MAX_PER_ORDER_LIMIT = 50;
export const ORDER_LIMIT_PER_HOUR = 10;

const int = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);

/** Two-digit year of the event + "9": e.g. 269 -> VS 2690001, 2690002 ... */
export const defaultVsPrefix = (eventStart: Date) => `${String(eventStart.getUTCFullYear() % 100).padStart(2, "0")}9`;

/** Stored (untrusted) JSON -> settings, defaults filled in. */
export function readTicketSettings(raw: unknown, eventStart: Date): TicketSettings {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  return {
    maxPerOrder: int(o.maxPerOrder, 1, MAX_PER_ORDER_LIMIT) ?? 10,
    totalCapacity: int(o.totalCapacity, 1, 1_000_000),
    vsPrefix: typeof o.vsPrefix === "string" && /^\d{1,6}$/.test(o.vsPrefix) ? o.vsPrefix : defaultVsPrefix(eventStart),
    docTemplate: typeof o.docTemplate === "string" && /^[\w-]{20,}$/.test(o.docTemplate) ? o.docTemplate : null,
    showLeft: o.showLeft !== false,
    texts: readTexts(o.texts),
    remindAfterDays: int(o.remindAfterDays, 1, 60),
    cancelAfterDays: int(o.cancelAfterDays, 1, 90),
    organizerEmails: Array.isArray(o.organizerEmails) ? o.organizerEmails.filter((e): e is string => typeof e === "string" && /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(e)).slice(0, 20) : [],
    organizerCopy: Object.fromEntries(Object.entries(o.organizerCopy && typeof o.organizerCopy === "object" ? o.organizerCopy : {}).filter(([, v]) => v === "copy" || v === "notice")) as Record<string, "copy" | "notice">,
    tables: readTables(o.tables),
    listColumns: Array.isArray(o.listColumns) ? o.listColumns.filter((k): k is string => typeof k === "string" && k.length <= 80).slice(0, 60) : null,
  };
}

function readTables(raw: unknown): TableSetup | null {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : null) as Record<string, unknown> | null;
  const count = int(o?.count, 1, 500), size = int(o?.size, 1, 50);
  const types = Array.isArray(o?.types) ? (o!.types as unknown[]).filter((k): k is string => typeof k === "string").slice(0, 50) : [];
  return count && size && types.length ? { count, size, types, own: int(o?.own, 1, count) } : null;
}

/**
 * Table numbers for an order's n places, given the free places per table (1..count). Never splits an order that fits
 * one table. Bigger orders take whole empty tables first. A smaller group gets an empty table of its own while fewer
 * than `own` tables are taken; otherwise the fullest table it still fits (so partly filled tables get completed and
 * empty ones stay whole for groups). null = not enough free places.
 */
export function seatOrder(free: Map<number, number>, n: number, size: number, own: number | null = null): number[] | null {
  const left = new Map(free);
  const taken = [...left.values()].filter((f) => f < size).length;
  if (n < size && own !== null && taken < own) {
    const empty = [...left.entries()].filter(([, f]) => f === size).sort((a, b) => a[0] - b[0])[0];
    if (empty) return Array(n).fill(empty[0]);
  }
  if ([...left.values()].reduce((a, b) => a + b, 0) < n) return null;
  const out: number[] = [];
  let rest = n;
  const byNo = () => [...left.entries()].filter(([, f]) => f > 0).sort((a, b) => a[0] - b[0]);
  while (rest > 0) {
    const empty = rest >= size ? byNo().find(([, f]) => f === size) : undefined;
    const fit = byNo().filter(([, f]) => f >= rest).sort((a, b) => a[1] - b[1] || a[0] - b[0])[0];
    // Neither: the table with the most free places takes what it can.
    const [no, f] = empty ?? fit ?? byNo().sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    const take = Math.min(f, rest);
    for (let i = 0; i < take; i++) out.push(no);
    left.set(no, f - take);
    rest -= take;
  }
  return out;
}

/** "7" or "7, 8": the tables of an order's tickets, in order, once each. */
export const tablesLine = (nos: (number | null)[]) => [...new Set(nos.filter((x): x is number => x !== null))].sort((a, b) => a - b).join(", ");

export const ticketTypes = (rules: PriceRules | null): TicketType[] =>
  (rules?.categories ?? []).map((c) => ({ key: c.key, label: c.label, priceCzk: c.priceCzk, capacity: c.capacity ?? null }));

/** Variable symbol of order `number`: prefix + the number on 4 digits (max 10 digits). */
export const orderVs = (prefix: string, number: number) => `${prefix}${String(number).padStart(4, "0")}`.slice(0, 10);

/** Tickets still on sale: per type and in total (null = no limit). `sold` counts tickets of orders not cancelled. */
export function remaining(types: TicketType[], settings: TicketSettings, sold: Record<string, number>): { perType: Record<string, number | null>; total: number | null } {
  const soldTotal = Object.values(sold).reduce((a, b) => a + b, 0);
  const total = settings.totalCapacity === null ? null : Math.max(0, settings.totalCapacity - soldTotal);
  const perType: Record<string, number | null> = {};
  // Places at tables: one pool for every seated type.
  const tbl = settings.tables;
  const seatsLeft = tbl ? Math.max(0, tbl.count * tbl.size - tbl.types.reduce((a, k) => a + (sold[k] ?? 0), 0)) : null;
  for (const t of types) {
    const own = t.capacity === null ? null : Math.max(0, t.capacity - (sold[t.key] ?? 0));
    let cap = own === null ? total : total === null ? own : Math.min(own, total);
    if (seatsLeft !== null && tbl!.types.includes(t.key)) cap = cap === null ? seatsLeft : Math.min(cap, seatsLeft);
    perType[t.key] = cap;
  }
  return { perType, total };
}

/** R4-9 (audit2): how many one order may still take -- the per-order maximum, never more than what's left in total. */
export const orderCap = (maxPerOrder: number, totalLeft: number | null) => (totalLeft === null ? maxPerOrder : Math.min(maxPerOrder, totalLeft));

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 200;

/**
 * One order from the form -> clean order or error codes: "name", "email", "count" (nothing
 * picked), "max" (over maxPerOrder), "sold_out.<key>" / "sold_out" (not enough left).
 * The server runs it again inside the per-event lock with fresh `sold` numbers.
 */
export function validateOrder(
  body: unknown,
  ctx: { types: TicketType[]; settings: TicketSettings; sold: Record<string, number> }
): { ok: true; data: CleanOrder } | { ok: false; errors: string[] } {
  const o = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const errors: string[] = [];
  const buyerName = str(o.buyerName, 120);
  const email = str(o.email);
  const phone = str(o.phone, 40) || null;
  if (!buyerName) errors.push("name");
  if (!isEmail(email)) errors.push("email");

  const counts = (o.counts && typeof o.counts === "object" ? o.counts : {}) as Record<string, unknown>;
  const items: OrderItem[] = [];
  for (const t of ctx.types) {
    const n = int(counts[t.key], 0, MAX_PER_ORDER_LIMIT) ?? 0;
    if (n > 0) items.push({ key: t.key, label: t.label, priceCzk: t.priceCzk, count: n });
  }
  const count = items.reduce((a, i) => a + i.count, 0);
  if (count === 0) errors.push("count");
  else if (count > ctx.settings.maxPerOrder) errors.push("max");
  else {
    const left = remaining(ctx.types, ctx.settings, ctx.sold);
    for (const i of items) if (left.perType[i.key] !== null && i.count > left.perType[i.key]!) errors.push(`sold_out.${i.key}`);
    const tbl = ctx.settings.tables;
    const seated = tbl ? items.filter((i) => tbl.types.includes(i.key)) : [];
    const seatsLeft = tbl ? tbl.count * tbl.size - tbl.types.reduce((a, k) => a + (ctx.sold[k] ?? 0), 0) : 0;
    if (seated.length > 1 && seated.reduce((a, i) => a + i.count, 0) > seatsLeft && !errors.some((e) => e.startsWith("sold_out"))) errors.push(`sold_out.${seated[0].key}`);
    if (left.total !== null && count > left.total && !errors.some((e) => e.startsWith("sold_out"))) errors.push("sold_out");
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, data: { buyerName, email, phone, note: str(o.note, 1000), items, totalCzk: items.reduce((a, i) => a + i.priceCzk * i.count, 0) } };
}

/** "2× Vstupné (300 Kč), 1× Student (150 Kč)" */
export const itemsLine = (items: OrderItem[]) => items.map((i) => `${i.count}× ${i.label} (${i.priceCzk} Kč)`).join(", ");

/** What a scan answers. */
export type ScanResult =
  | { status: "valid"; buyerName: string; priceLabel: string; seq: number; count: number; orderNumber: number; table: number | null }
  | { status: "used"; usedAt: string; buyerName: string; priceLabel: string }
  | { status: "unpaid" | "cancelled"; buyerName: string }
  | { status: "unknown" };

/** The code from a scan: the QR holds it bare, a hand-typed one may have spaces / lowercase. */
export const normalizeTicketCode = (raw: unknown) => (typeof raw === "string" ? raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32) : "");

/** When a ticket went through the door, to the second (Czech time): "21. 10. 2026 20:15:03". */
export const scanTime = (iso: string | Date) =>
  new Date(iso).toLocaleString("cs-CZ", { timeZone: "Europe/Prague", day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
