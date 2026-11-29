import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { templateScope } from "@/lib/template-scope";

// Šablony e-mailů sub-menu (2026-11-29): per template, which events have their own copy (names + ids, for links),
// and how often / when it was last sent from Lidé (portal link / invitation / own templates). Counts only.
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const scope = await templateScope(req, user, false);
  if ("error" in scope) return scope.error;
  if (!scope.organizationId) return NextResponse.json({ copies: {}, sent: {} });
  const [copies, sent] = await Promise.all([
    prisma.eventEmailTemplate.findMany({ where: { event: { organizationId: scope.organizationId } }, select: { purposeKey: true, event: { select: { id: true, name: true } } } }),
    prisma.childEmailLog.groupBy({ by: ["purposeKey"], where: { child: { organizationId: scope.organizationId }, status: "sent" }, _count: true, _max: { sentAt: true } }),
  ]);
  const byKey: Record<string, { id: string; name: string }[]> = {};
  for (const c of copies) (byKey[c.purposeKey] ??= []).push(c.event);
  return NextResponse.json({ copies: byKey, sent: Object.fromEntries(sent.map((s) => [s.purposeKey, { count: s._count, last: s._max.sentAt }])) });
}
