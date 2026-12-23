// Veřejná akce, server side (docs/public-event-tickets-spec.md): orders, the three automatic
// e-mails, payment (bank check / by hand), cancelling and the door check-in. The pure rules are
// in src/lib/tickets.ts.
import crypto from "crypto";
import { cleanTicketAnswers, ticketFieldVars } from "@/lib/ticket-fields";
import { ticketFormFields } from "@/lib/ticket-fields-server";
import QRCode from "qrcode";
import { prisma } from "@/lib/prisma";
import type { Event, TicketOrder, Ticket } from "@/generated/prisma";
import { readPriceRules } from "@/lib/price-rules";
import { itemsLine, orderVs, readTicketSettings, seatOrder, tablesLine, ticketTypes, validateOrder, type OrderItem, type ScanResult, type TableSetup } from "@/lib/tickets";
import { resolveEmailTemplate, senderIdentity, substituteVariables } from "@/lib/email-template";
import { TICKET_TABLE_PURPOSE_KEY, TICKET_CANCEL_PURPOSE_KEY, TICKET_DOCUMENT_PURPOSE_KEY, TICKET_ORDER_PURPOSE_KEY, TICKET_REMINDER_PURPOSE_KEY, TICKET_SEND_PURPOSE_KEY } from "@/lib/email-template-purpose-keys";
import { eventSender } from "@/lib/auto-accept";
import { sendEmailWithOptionalAttachment } from "@/lib/mail";
import { templateFiles } from "@/lib/email-files";
import { inlineMark, type InlineImage } from "@/lib/mail-mime";
import { buildSpaydString, czechAccountToIban } from "@/lib/qr-platba";
import { renderTicketsPdf } from "@/lib/tickets-pdf";

type OrderWithTickets = TicketOrder & { tickets: Ticket[] };

// No 0/O, 1/I: read out or typed at the door without mix-ups.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** 12 random characters (~60 bits): the QR content, never derived from ids. */
export function newTicketCode(): string {
  return Array.from(crypto.randomBytes(12), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}
export const formatTicketCode = (code: string) => code.match(/.{1,4}/g)?.join("-") ?? code;

const startOfToday = () => new Date(new Date().toISOString().slice(0, 10));

/** The public event a slug opens for ticket sales -- like publicEvent(), for kind public_event. */
export const isOnSale = (e: Pick<Event, "kind" | "status" | "registrationDeadline">) => e.kind === "public_event" && e.status === "active" && (!e.registrationDeadline || e.registrationDeadline >= startOfToday());

/** Tickets of orders not cancelled, per price type. */
export async function soldCounts(eventId: string, db: Pick<typeof prisma, "ticket"> = prisma): Promise<Record<string, number>> {
  const rows = await db.ticket.groupBy({ by: ["priceKey"], where: { eventId, order: { status: { not: "cancelled" } } }, _count: true });
  return Object.fromEntries(rows.map((r) => [r.priceKey, r._count]));
}

/** Free places per table (1..count) -- tickets of orders not cancelled hold theirs, unpaid ones too. */
export async function tableFree(eventId: string, tbl: TableSetup, db: Pick<typeof prisma, "ticket"> = prisma): Promise<Map<number, number>> {
  const rows = await db.ticket.groupBy({ by: ["tableNo"], where: { eventId, tableNo: { not: null }, order: { status: { not: "cancelled" } } }, _count: true });
  const taken = new Map(rows.map((r) => [r.tableNo!, r._count]));
  return new Map(Array.from({ length: tbl.count }, (_, i) => [i + 1, Math.max(0, tbl.size - (taken.get(i + 1) ?? 0))]));
}

/**
 * Seats every order that has places at tables without a table yet (oldest order first), e.g. after tables were set up
 * or added. Orders already seated stay where they are. Returns how many orders got a table.
 */
export async function seatUnseated(eventId: string): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const event = await tx.event.findUniqueOrThrow({ where: { id: eventId }, select: { ticketSettings: true, startDate: true } });
    const tbl = readTicketSettings(event.ticketSettings, event.startDate).tables;
    if (!tbl) return 0;
    await tx.$queryRaw`SELECT id FROM events WHERE id = ${eventId} FOR UPDATE`;
    const waiting = await tx.ticket.findMany({ where: { eventId, tableNo: null, priceKey: { in: tbl.types }, order: { status: { not: "cancelled" } } }, select: { id: true, orderId: true, order: { select: { number: true } } }, orderBy: [{ order: { number: "asc" } }, { seq: "asc" }] });
    const free = await tableFree(eventId, tbl, tx);
    let seated = 0;
    for (const orderId of [...new Set(waiting.map((w) => w.orderId))]) {
      const ids = waiting.filter((w) => w.orderId === orderId).map((w) => w.id);
      const seats = seatOrder(free, ids.length, tbl.size, tbl.own);
      if (!seats) continue;
      for (const [i, id] of ids.entries()) await tx.ticket.update({ where: { id }, data: { tableNo: seats[i] } });
      for (const no of seats) free.set(no, free.get(no)! - 1);
      seated++;
    }
    return seated;
  });
}

/** Moves an order's places to one table (all of them; only when they fit there). */
export async function moveOrderToTable(eventId: string, orderId: string, table: number): Promise<"ok" | "no_room" | "bad"> {
  return prisma.$transaction(async (tx) => {
    const event = await tx.event.findUniqueOrThrow({ where: { id: eventId }, select: { ticketSettings: true, startDate: true } });
    const tbl = readTicketSettings(event.ticketSettings, event.startDate).tables;
    if (!tbl || table < 1 || table > tbl.count) return "bad";
    await tx.$queryRaw`SELECT id FROM events WHERE id = ${eventId} FOR UPDATE`;
    const mine = await tx.ticket.findMany({ where: { eventId, orderId, priceKey: { in: tbl.types }, order: { status: { not: "cancelled" } } }, select: { id: true, tableNo: true } });
    if (!mine.length) return "bad";
    const free = (await tableFree(eventId, tbl, tx)).get(table)! + mine.filter((m) => m.tableNo === table).length;
    if (mine.length > free) return "no_room";
    await tx.ticket.updateMany({ where: { id: { in: mine.map((m) => m.id) } }, data: { tableNo: table } });
    return "ok";
  });
}

/**
 * After the tables changed (fewer tables, smaller ones, a type no longer at tables): places that no longer fit lose
 * their table -- on a table that's now too small, the newest orders leave first. They show as unseated.
 */
export async function fitTables(eventId: string, tbl: TableSetup | null): Promise<void> {
  if (!tbl) {
    await prisma.ticket.updateMany({ where: { eventId, tableNo: { not: null } }, data: { tableNo: null } });
    return;
  }
  await prisma.ticket.updateMany({ where: { eventId, OR: [{ tableNo: { gt: tbl.count } }, { tableNo: { not: null }, priceKey: { notIn: tbl.types } }] }, data: { tableNo: null } });
  const rows = await prisma.ticket.findMany({ where: { eventId, tableNo: { not: null }, order: { status: { not: "cancelled" } } }, select: { tableNo: true, orderId: true, order: { select: { number: true } } } });
  for (let no = 1; no <= tbl.count; no++) {
    const here = rows.filter((r) => r.tableNo === no);
    let over = here.length - tbl.size;
    for (const orderId of [...new Set(here.sort((a, b) => b.order.number - a.order.number).map((r) => r.orderId))]) {
      if (over <= 0) break;
      await prisma.ticket.updateMany({ where: { orderId, tableNo: no }, data: { tableNo: null } });
      over -= here.filter((r) => r.orderId === orderId).length;
    }
  }
}

/** What the ticket form says about tables: their size, the own-table limit and how many are taken / still empty. */
export async function publicTableInfo(eventId: string, tbl: TableSetup | null) {
  if (!tbl) return null;
  const free = [...(await tableFree(eventId, tbl)).values()];
  return { size: tbl.size, own: tbl.own, types: tbl.types, taken: free.filter((f) => f < tbl.size).length, empty: free.filter((f) => f === tbl.size).length };
}

/** "Poslat čísla stolů" (Stoly page): the table e-mail to every paid order with a table. Returns sent / failed. */
export async function sendTableMails(eventId: string): Promise<{ sent: number; failed: number }> {
  const orders = await prisma.ticketOrder.findMany({ where: { eventId, status: "paid", tickets: { some: { tableNo: { not: null } } } }, select: { id: true }, orderBy: { number: "asc" } });
  let sent = 0;
  for (const o of orders) if (await sendOrderMail(o.id, TICKET_TABLE_PURPOSE_KEY)) sent++;
  return { sent, failed: orders.length - sent };
}

export function eventSaleSetup(event: Pick<Event, "priceRules" | "ticketSettings" | "startDate">) {
  return { types: ticketTypes(readPriceRules(event.priceRules)), settings: readTicketSettings(event.ticketSettings, event.startDate) };
}

// Exporty do tabulek of kind "orders" that wait for this change (2026-12-18); never throws.
const orderExports = (eventId: string, c: "order_new" | "order_paid" | "order_cancelled") => import("@/lib/sheet-export").then((m) => m.runOrderExports(eventId, c));

/**
 * A new order: validated again inside a per-event row lock (two buyers can't both get the last
 * ticket), numbered, its tickets created with their codes. Then the order e-mail goes out (a failed
 * send is kept in sendError, the order stays).
 */
export async function createTicketOrder(event: Event, body: unknown, source: "public" | "portal"): Promise<{ ok: true; order: OrderWithTickets } | { ok: false; errors: string[] }> {
  const { types, settings } = eventSaleSetup(event);
  // R4-10 (audit2): a paid order needs somewhere to pay to and a mailbox to send the details from.
  const ready = await saleReadiness(event);
  // The event's own fields on the ticket form (once per order); never copied to people.
  const answers = cleanTicketAnswers(await ticketFormFields(event.id), (body as { fields?: unknown } | null)?.fields);
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM events WHERE id = ${event.id} FOR UPDATE`;
    const checked = validateOrder(body, { types, settings, sold: await soldCounts(event.id, tx) });
    if (!checked.ok) return { ...checked, errors: [...checked.errors, ...answers.errors] };
    if (answers.errors.length) return { ok: false as const, errors: answers.errors };
    if (checked.data.totalCzk > 0 && !(ready.account && ready.sender)) return { ok: false as const, errors: ["payment_not_ready"] };
    const last = await tx.ticketOrder.aggregate({ where: { eventId: event.id }, _max: { number: true } });
    const number = (last._max.number ?? 0) + 1;
    const { items, ...buyer } = checked.data;
    let seq = 0;
    // Places at tables get their table right away (unpaid orders hold them; cancelling frees them).
    const tbl = settings.tables;
    const seatedCount = tbl ? items.filter((i) => tbl.types.includes(i.key)).reduce((a, i) => a + i.count, 0) : 0;
    const seats = tbl && seatedCount ? (seatOrder(await tableFree(event.id, tbl, tx), seatedCount, tbl.size, tbl.own) ?? []) : [];
    let seat = 0;
    const order = await tx.ticketOrder.create({
      data: {
        eventId: event.id,
        number,
        variableSymbol: orderVs(settings.vsPrefix, number),
        buyerName: buyer.buyerName,
        email: buyer.email,
        phone: buyer.phone,
        note: buyer.note || null,
        ...(Object.keys(answers.values).length && { fieldValues: answers.values }),
        items,
        totalCzk: buyer.totalCzk,
        source,
        publicToken: crypto.randomBytes(24).toString("base64url"),
        tickets: { create: items.flatMap((i) => Array.from({ length: i.count }, () => ({ eventId: event.id, code: newTicketCode(), seq: ++seq, priceKey: i.key, priceLabel: i.label, tableNo: tbl?.types.includes(i.key) ? (seats[seat++] ?? null) : null }))) },
      },
      include: { tickets: { orderBy: { seq: "asc" } } },
    });
    return { ok: true as const, order };
  });
  if (!result.ok) return result;
  // Free order (all prices 0): nothing to pay, the tickets go out at once.
  if (result.order.totalCzk === 0) await markTicketOrderPaid(result.order.id, { via: "manual", userId: null });
  else await sendOrderMail(result.order.id, TICKET_ORDER_PURPOSE_KEY);
  await orderExports(event.id, "order_new");
  return result;
}

/** R4-10 (audit2): can this event take paid orders -- a payment account and a connected sender mailbox. */
export async function saleReadiness(event: Pick<Event, "registrationBankAccountNumber" | "registrationBankCode" | "senderEmail">) {
  return { account: !!(event.registrationBankAccountNumber && event.registrationBankCode), sender: !!(await eventSender(event)) };
}

/** "123456789/2010" + the SPAYD QR payload of the order (null = the event's account isn't usable). */
export function paymentInfo(event: Pick<Event, "registrationBankAccountNumber" | "registrationBankCode" | "name">, order: Pick<TicketOrder, "totalCzk" | "variableSymbol" | "number">) {
  const account = event.registrationBankAccountNumber && event.registrationBankCode ? `${event.registrationBankAccountNumber}/${event.registrationBankCode}` : null;
  const iban = account ? czechAccountToIban(event.registrationBankAccountNumber!, event.registrationBankCode!) : null;
  const spayd = iban ? buildSpaydString(iban, order.totalCzk, `${event.name} obj ${order.number}`, order.variableSymbol) : null;
  return { account, spayd };
}

const dateCs = (d: Date) => d.toLocaleDateString("cs-CZ", { timeZone: "UTC" });
const dateRange = (a: Date, b: Date) => (dateCs(a) === dateCs(b) ? dateCs(a) : `${dateCs(a)} – ${dateCs(b)}`);

async function orderContext(orderId: string) {
  const order = await prisma.ticketOrder.findUniqueOrThrow({ where: { id: orderId }, include: { tickets: { orderBy: { seq: "asc" } }, event: { include: { organization: { select: { name: true } } } } } });
  const sender = await eventSender(order.event);
  const user = sender ? await prisma.user.findUnique({ where: { id: sender.userId } }) : null;
  const signature = senderIdentity(user, order.event.organization.name).signature;
  const pay = paymentInfo(order.event, order);
  const vars: Record<string, string> = {
    // The event's own ticket-form fields first: the fixed order values below win on a clash.
    ...ticketFieldVars(await ticketFormFields(order.eventId), order.fieldValues as Record<string, unknown> | null),
    event_name: order.event.name,
    event_date: dateRange(order.event.startDate, order.event.endDate),
    event_place: order.event.location ?? "",
    buyer_name: order.buyerName,
    order_number: String(order.number),
    order_items: itemsLine(order.items as OrderItem[]),
    order_total: `${order.totalCzk} Kč`,
    ticket_count: String(order.tickets.length),
    // "7" or "7, 8" (2026-12-22); in the tickets PDF each ticket's own table.
    table: tablesLine(order.tickets.map((t) => t.tableNo)),
    sender_email: sender?.email ?? "",
    signature,
    organization_name: order.event.organization.name,
    payment_account: pay.account ?? "",
    variable_symbol: order.variableSymbol,
    // Payment details for the e-mail text (2026-10-23); {{payment_qr}} = the QR image right in the text.
    payment_amount: `${order.totalCzk} Kč`,
    payment_message: `${order.event.name} obj ${order.number}`,
    payment_iban: pay.account ? (czechAccountToIban(order.event.registrationBankAccountNumber ?? "", order.event.registrationBankCode ?? "") ?? "") : "",
    payment_qr: pay.spayd ? inlineMark("payment_qr") : "",
    payment_details: pay.account
      ? [`Číslo účtu: ${pay.account}`, `Částka: ${order.totalCzk} Kč`, `Variabilní symbol: ${order.variableSymbol}`].join("\n")
      : "",
  };
  return { order, sender, vars, pay };
}

/** The tickets PDF of an order (admin download, the tickets e-mail, the settings preview). */
export async function ticketsPdfOf(orderId: string): Promise<Buffer> {
  const { order, vars } = await orderContext(orderId);
  const template = (await resolveEmailTemplate(order.eventId, TICKET_DOCUMENT_PURPOSE_KEY)).body;
  const { docTemplate } = readTicketSettings(order.event.ticketSettings, order.event.startDate);
  return renderTicketsPdf(
    template,
    order.tickets.map((t) => ({ code: t.code, vars: { ...vars, ticket_no: String(t.seq), ticket_code: formatTicketCode(t.code), price_type: t.priceLabel, table: t.tableNo ? String(t.tableNo) : "" } })),
    docTemplate ? { eventId: order.eventId, docId: docTemplate } : undefined
  );
}

/** The short notification for the organizers: who, what, how much, which e-mail went out. */
export const organizerNotice = (v: Record<string, string>, subject: string) =>
  [`Objednávka č. ${v.order_number} – ${v.buyer_name}`, `Vstupenky: ${v.order_items}`, `Celkem: ${v.order_total}`, `Variabilní symbol: ${v.variable_symbol}`, "", `Kupujícímu právě odešel e-mail „${subject}“.`, "", "Tato zpráva vám přišla jako kopie podle nastavení vstupenek."].join("\n");

/**
 * One of the three automatic e-mails, as the event's sending account. Never throws: the outcome
 * is in sendError (null = sent) / ticketsSentAt, which the orders page shows.
 */
export async function sendOrderMail(orderId: string, purposeKey: string): Promise<boolean> {
  try {
    const { order, sender, vars, pay } = await orderContext(orderId);
    if (!sender) throw new Error("no_sender");
    const template = await resolveEmailTemplate(order.eventId, purposeKey);
    const attachments: { buffer: Buffer; filename: string; mimeType: string }[] = [];
    const inline: InlineImage[] = [];
    // The payment QR: inside the text where the template has {{payment_qr}}, else attached (order e-mail).
    const wantsQr = pay.spayd && (template.body.includes("{{payment_qr}}") || purposeKey === TICKET_ORDER_PURPOSE_KEY);
    if (wantsQr) {
      const qr = await QRCode.toBuffer(pay.spayd!, { width: 400, margin: 2 });
      if (template.body.includes("{{payment_qr}}")) inline.push({ cid: "payment_qr", buffer: qr, mimeType: "image/png", alt: "QR platba" });
      else attachments.push({ buffer: qr, filename: "qr-platba.png", mimeType: "image/png" });
    }
    if (purposeKey === TICKET_SEND_PURPOSE_KEY) attachments.push({ buffer: await ticketsPdfOf(orderId), filename: `vstupenky-${order.number}.pdf`, mimeType: "application/pdf" });
    attachments.push(...(await templateFiles(order.event.organizationId, order.eventId, purposeKey)));
    const subject = substituteVariables(template.subject, vars);
    const body = substituteVariables(template.body, vars);
    await sendEmailWithOptionalAttachment({ to: order.email, fromName: order.event.organization.name, senderEmail: sender.email, subject, body, attachments, inline });
    // Copies for the organizers (2026-12-18, Vstupenky → Kopie organizátorům): the same e-mail or a short notice.
    // A failed copy never fails the buyer's send.
    const { organizerEmails, organizerCopy } = readTicketSettings(order.event.ticketSettings, order.event.startDate);
    const mode = organizerCopy[purposeKey];
    for (const to of mode ? organizerEmails : []) {
      const mail =
        mode === "copy"
          ? { subject: `Kopie: ${subject}`, body, attachments, inline }
          : { subject: `${vars.buyer_name}: ${subject}`, body: organizerNotice(vars, subject) };
      await sendEmailWithOptionalAttachment({ to, fromName: order.event.organization.name, senderEmail: sender.email, ...mail }).catch((err) => console.log(`[tickets] copy for order ${orderId}:`, String(err).slice(0, 200)));
    }
    await prisma.ticketOrder.update({ where: { id: orderId }, data: { sendError: null, ...(purposeKey === TICKET_SEND_PURPOSE_KEY && { ticketsSentAt: new Date() }) } });
    return true;
  } catch (err) {
    const code = err instanceof Error ? err.message.slice(0, 200) : "send_failed";
    console.log(`[tickets] ${purposeKey} for order ${orderId} failed: ${code}`);
    await prisma.ticketOrder.update({ where: { id: orderId }, data: { sendError: `${purposeKey}: ${code}` } }).catch(() => {});
    return false;
  }
}

/** pending -> paid (only once), then the tickets e-mail. False = it wasn't pending. */
export async function markTicketOrderPaid(orderId: string, o: { via: "bank" | "manual"; userId: string | null; movementRowId?: string }): Promise<boolean> {
  const done = await prisma.$transaction(async (tx) => {
    const { count } = await tx.ticketOrder.updateMany({ where: { id: orderId, status: "pending" }, data: { status: "paid", paidAt: new Date(), paidVia: o.via, paidByUserId: o.userId } });
    if (o.movementRowId) {
      await tx.bankMovement.update({ where: { id: o.movementRowId }, data: count ? { status: "settled", reason: null, ticketOrderId: orderId } : { status: "review", reason: "duplicate", ticketOrderId: orderId } });
    }
    return count > 0;
  });
  if (done) {
    await sendOrderMail(orderId, TICKET_SEND_PURPOSE_KEY);
    const { eventId } = await prisma.ticketOrder.findUniqueOrThrow({ where: { id: orderId }, select: { eventId: true } });
    await orderExports(eventId, "order_paid");
  }
  return done;
}

/** Cancel: its tickets stop working (scan = cancelled) and go back on sale; the buyer is told. userId null = automatic. */
export async function cancelTicketOrder(orderId: string, userId: string | null): Promise<boolean> {
  const { count } = await prisma.ticketOrder.updateMany({ where: { id: orderId, status: { not: "cancelled" } }, data: { status: "cancelled", cancelledAt: new Date(), cancelledById: userId } });
  if (count) {
    // Its places at tables are free again.
    await prisma.ticket.updateMany({ where: { orderId, tableNo: { not: null } }, data: { tableNo: null } });
    await sendOrderMail(orderId, TICKET_CANCEL_PURPOSE_KEY);
    const { eventId } = await prisma.ticketOrder.findUniqueOrThrow({ where: { id: orderId }, select: { eventId: true } });
    await orderExports(eventId, "order_cancelled");
  }
  return count > 0;
}

/** The door: a code of THIS event, paid, not used yet -> marked used now (once, even when two phones scan it). */
export async function scanTicket(eventId: string, code: string, by: string): Promise<ScanResult> {
  const ticket = code ? await prisma.ticket.findUnique({ where: { code }, include: { order: { select: { status: true, buyerName: true, number: true, _count: { select: { tickets: true } } } } } }) : null;
  if (!ticket || ticket.eventId !== eventId) return { status: "unknown" };
  if (ticket.order.status === "cancelled") return { status: "cancelled", buyerName: ticket.order.buyerName };
  if (ticket.order.status === "pending") return { status: "unpaid", buyerName: ticket.order.buyerName };
  const { count } = await prisma.ticket.updateMany({ where: { id: ticket.id, usedAt: null }, data: { usedAt: new Date(), usedBy: by } });
  if (!count) {
    const used = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id }, select: { usedAt: true } });
    return { status: "used", usedAt: used.usedAt!.toISOString(), buyerName: ticket.order.buyerName, priceLabel: ticket.priceLabel };
  }
  return { status: "valid", buyerName: ticket.order.buyerName, priceLabel: ticket.priceLabel, seq: ticket.seq, count: ticket.order._count.tickets, orderNumber: ticket.order.number, table: ticket.tableNo };
}

/** At the door: paid tickets, already in. */
export async function doorCounts(eventId: string) {
  const [paid, used] = await Promise.all([
    prisma.ticket.count({ where: { eventId, order: { status: "paid" } } }),
    prisma.ticket.count({ where: { eventId, order: { status: "paid" }, usedAt: { not: null } } }),
  ]);
  return { paid, used };
}

/** Bank check (src/lib/bank/check.ts): orders of public events checking this account, as matcher candidates. */
export async function ticketOrderCandidates(bankAccountId: string) {
  const orders = await prisma.ticketOrder.findMany({
    where: { event: { kind: "public_event", bankAccountId, bankCheckEnabled: true }, totalCzk: { gt: 0 } },
    select: { id: true, variableSymbol: true, totalCzk: true, status: true, createdAt: true },
  });
  return orders.map((o) => ({ orderId: o.id, vs: o.variableSymbol, expected: o.totalCzk, paid: o.status !== "pending", createdAt: o.createdAt }));
}

/**
 * Unpaid orders (2026-12-18, every 5 minutes from the automation sweep): the payment reminder N days after
 * ordering (once), and the automatic cancel after M days -- never sooner than a day after the reminder, and only
 * right after a fresh bank check (a payment that just arrived is paired first, not cancelled). Free orders never.
 */
export async function sweepUnpaidOrders(now = new Date()): Promise<{ reminded: number; cancelled: number }> {
  const DAY = 24 * 3600 * 1000;
  const ago = (days: number) => new Date(now.getTime() - days * DAY);
  let reminded = 0;
  let cancelled = 0;
  const events = await prisma.event.findMany({ where: { kind: "public_event", status: "active" }, select: { id: true, ticketSettings: true, startDate: true, bankCheckEnabled: true, bankAccountId: true } });
  for (const e of events) {
    const s = readTicketSettings(e.ticketSettings, e.startDate);
    const pending = { eventId: e.id, status: "pending" as const, totalCzk: { gt: 0 } };
    if (s.remindAfterDays) {
      const due = await prisma.ticketOrder.findMany({ where: { ...pending, reminderSentAt: null, createdAt: { lte: ago(s.remindAfterDays) } }, select: { id: true } });
      for (const o of due) {
        // Claimed first: two sweeps never send the same reminder twice.
        const { count } = await prisma.ticketOrder.updateMany({ where: { id: o.id, status: "pending", reminderSentAt: null }, data: { reminderSentAt: now } });
        if (count && (await sendOrderMail(o.id, TICKET_REMINDER_PURPOSE_KEY))) reminded++;
      }
    }
    if (s.cancelAfterDays) {
      const where = { ...pending, createdAt: { lte: ago(s.cancelAfterDays) }, ...(s.remindAfterDays && { reminderSentAt: { lte: ago(1) } }) };
      if (!(await prisma.ticketOrder.count({ where }))) continue;
      if (e.bankCheckEnabled && e.bankAccountId) {
        const { checkBankAccount } = await import("@/lib/bank/check");
        const r = await checkBankAccount(e.bankAccountId, { reason: "cron" });
        // Not checked now (Fio's 30 s limit, an error): the next sweep tries again.
        if (r.status === "throttled" || r.status === "error") continue;
      }
      for (const o of await prisma.ticketOrder.findMany({ where, select: { id: true } })) if (await cancelTicketOrder(o.id, null)) cancelled++;
    }
  }
  return { reminded, cancelled };
}
