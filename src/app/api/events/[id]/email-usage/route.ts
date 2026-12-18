import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { requireAnyModuleAccess } from "@/lib/module-access";

// Pošta's sub-menu (2026-11-29): which templates this event has its own copy of, which the automation uses,
// and how often / when each kind was last sent here (by the key sends are logged under). Counts only.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const { id: eventId } = await params;
  const denied = await requireAnyModuleAccess(user, eventId, ["participants", "health", "mail", "tickets"]);
  if (denied) return denied;
  const [own, rules, sent] = await Promise.all([
    prisma.eventEmailTemplate.findMany({ where: { eventId }, select: { purposeKey: true } }),
    prisma.mailRule.findMany({ where: { eventId, active: true }, select: { purposeKey: true, condition: true } }),
    prisma.parentEmailLog.groupBy({ by: ["purposeKey"], where: { participant: { eventId }, status: "sent" }, _count: true, _max: { sentAt: true } }),
  ]);
  return NextResponse.json({
    own: own.map((o) => o.purposeKey),
    rules: rules.map((r) => ({ purposeKey: r.purposeKey, condition: r.condition })),
    sent: Object.fromEntries(sent.map((s) => [s.purposeKey, { count: s._count, last: s._max.sentAt }])),
  });
}
