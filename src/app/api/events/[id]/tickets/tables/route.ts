import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { requireModuleAccess } from "@/lib/module-access";
import { prisma } from "@/lib/prisma";
import { readTicketSettings } from "@/lib/tickets";
import { moveOrderToTable, seatUnseated, sendTableMails } from "@/lib/tickets-server";

// Vstupenky → Stoly (2026-12-22): every table with the orders sitting there, and the orders with places at tables
// but no table yet. POST: { action: "send" } e-mails the table numbers, { action: "seat" } seats them all, { action: "move", orderId, table } moves one order.
// Anyone with Vstupenky; the tables themselves are set up in Nastavení akce (admins).
async function view(eventId: string) {
  const e = await prisma.event.findUniqueOrThrow({ where: { id: eventId }, select: { ticketSettings: true, startDate: true } });
  const tbl = readTicketSettings(e.ticketSettings, e.startDate).tables;
  if (!tbl) return { tables: null, unseated: [] };
  const tickets = await prisma.ticket.findMany({
    where: { eventId, priceKey: { in: tbl.types }, order: { status: { not: "cancelled" } } },
    select: { tableNo: true, order: { select: { id: true, number: true, buyerName: true, status: true, note: true } } },
  });
  type Seat = { orderId: string; number: number; buyerName: string; paid: boolean; note: string | null; places: number };
  const group = (list: typeof tickets): Seat[] => {
    const m = new Map<string, Seat>();
    for (const t of list) {
      const s = m.get(t.order.id) ?? { orderId: t.order.id, number: t.order.number, buyerName: t.order.buyerName, paid: t.order.status === "paid", note: t.order.note, places: 0 };
      s.places++;
      m.set(t.order.id, s);
    }
    return [...m.values()].sort((a, b) => a.number - b.number);
  };
  return {
    tables: { count: tbl.count, size: tbl.size, list: Array.from({ length: tbl.count }, (_, i) => ({ no: i + 1, orders: group(tickets.filter((t) => t.tableNo === i + 1)) })) },
    unseated: group(tickets.filter((t) => t.tableNo === null)),
  };
}

async function guard(id: string) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  return requireModuleAccess(user, id, "tickets");
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const denied = await guard(id);
  if (denied) return denied;
  return NextResponse.json(await view(id));
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const denied = await guard(id);
  if (denied) return denied;
  const b = (await req.json().catch(() => ({}))) as { action?: unknown; orderId?: unknown; table?: unknown };
  // "Poslat čísla stolů": the table e-mail to every paid order with a table.
  if (b.action === "send") return NextResponse.json({ ...(await view(id)), ...(await sendTableMails(id)) });
  if (b.action === "seat") {
    await seatUnseated(id);
    return NextResponse.json(await view(id));
  }
  if (b.action === "move" && typeof b.orderId === "string" && typeof b.table === "number") {
    const r = await moveOrderToTable(id, b.orderId, b.table);
    if (r !== "ok") return NextResponse.json({ error: r }, { status: 400 });
    return NextResponse.json(await view(id));
  }
  return NextResponse.json({ error: "bad_request" }, { status: 400 });
}
