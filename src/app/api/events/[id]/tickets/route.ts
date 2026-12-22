import { NextRequest, NextResponse } from "next/server";
import { ticketFieldVars } from "@/lib/ticket-fields";
import { ticketFormFields } from "@/lib/ticket-fields-server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { requireModuleAccess } from "@/lib/module-access";
import { remaining, tablesLine } from "@/lib/tickets";
import { doorCounts, eventSaleSetup, soldCounts } from "@/lib/tickets-server";
import { eventSender } from "@/lib/auto-accept";

// Vstupenky -> Objednávky (docs/public-event-tickets-spec.md): every order with its tickets' state,
// sales per price type, the door counts, and the event account's payments the bank check couldn't
// settle that look like ticket payments (the order's VS / this event's VS prefix).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const { id: eventId } = await params;
  const denied = await requireModuleAccess(user, eventId, "tickets");
  if (denied) return denied;

  const event = await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
  const { types, settings } = eventSaleSetup(event);
  const fields = await ticketFormFields(eventId);
  const [orders, sold, door, paidTickets, sender] = await Promise.all([
    prisma.ticketOrder.findMany({
      where: { eventId },
      orderBy: { number: "desc" },
      include: { tickets: { select: { seq: true, priceKey: true, priceLabel: true, usedAt: true, tableNo: true }, orderBy: { seq: "asc" } } },
    }),
    soldCounts(eventId),
    doorCounts(eventId),
    prisma.ticket.groupBy({ by: ["priceKey"], where: { eventId, order: { status: "paid" } }, _count: true }),
    eventSender(event),
  ]);
  const left = remaining(types, settings, sold);
  const review = event.bankAccountId
    ? await prisma.bankMovement.findMany({
        where: {
          bankAccountId: event.bankAccountId,
          status: "review",
          OR: [{ ticketOrder: { eventId } }, { ticketOrderId: null, participantId: null, variableSymbol: { startsWith: settings.vsPrefix } }],
        },
        orderBy: { bookedAt: "desc" },
        take: 100,
        select: { id: true, bookedAt: true, amount: true, variableSymbol: true, counterName: true, message: true, reason: true, ticketOrderId: true },
      })
    : [];

  return NextResponse.json({
    eventName: event.name,
    hasSender: !!sender,
    bankCheck: event.bankCheckEnabled && !!event.bankAccountId,
    types: types.map((t) => ({ ...t, sold: sold[t.key] ?? 0, paid: paidTickets.find((p) => p.priceKey === t.key)?._count ?? 0, left: left.perType[t.key] })),
    totalCapacity: settings.totalCapacity,
    // Sloupce (2026-12-18): the list's own columns, null = default.
    listColumns: settings.listColumns,
    // Tables (2026-12-22): the Stůl column and the Stoly link show only with tables set up.
    hasTables: !!settings.tables,
    totalLeft: left.total,
    door,
    // publicToken is the buyer's own status link -- not shown here.
    // The event's own ticket-form fields (Pole): labels + each order's answers as text.
    fields: fields.map((f) => ({ key: f.key, label: f.label })),
    orders: orders.map(({ tickets, ...o }) => ({ ...o, fieldValues: ticketFieldVars(fields, o.fieldValues as Record<string, unknown> | null), publicToken: undefined, ticketCount: tickets.length, table: tablesLine(tickets.map((x) => x.tableNo)), perType: Object.fromEntries(types.map((ty) => [ty.key, tickets.filter((x) => x.priceKey === ty.key).length])), usedCount: tickets.filter((t) => t.usedAt).length, scans: tickets.filter((t) => t.usedAt).map((t) => ({ seq: t.seq, priceLabel: t.priceLabel, usedAt: t.usedAt!.toISOString() })) })),
    review: review.map((m) => ({ ...m, amount: Number(m.amount) })),
  });
}
