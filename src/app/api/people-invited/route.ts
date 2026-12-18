import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getActingOrgId, isOrgAdmin } from "@/lib/org-scope";
import { invitedNotRegistered, portalOpenNow } from "@/lib/invite-reminder";

// Lidé → "Pozvaní, nepřihlášení na…" (2026-12-18): GET without ?event = the organization's events open in the portal
// now; with ?event=<id> = the people invited since that event exists who haven't registered for it (src/lib/invite-reminder.ts).
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!isOrgAdmin(user)) return NextResponse.json({ error: "admin_only" }, { status: 403 });
  const organizationId = await getActingOrgId(user);
  const eventId = new URL(req.url).searchParams.get("event");
  if (!eventId) {
    const now = new Date();
    const events = await prisma.event.findMany({
      where: { organizationId, status: "active", portalOpen: true, isTest: false, OR: [{ registrationConnected: true }, { kind: "membership" }] },
      select: { id: true, name: true, status: true, portalOpen: true, registrationConnected: true, kind: true, registrationDeadline: true },
      orderBy: { startDate: "asc" },
    });
    return NextResponse.json({ events: events.filter((e) => portalOpenNow(e, now)).map((e) => ({ id: e.id, name: e.name })) });
  }
  const event = await prisma.event.findFirst({ where: { id: eventId, organizationId }, select: { id: true } });
  if (!event) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ invited: (await invitedNotRegistered(eventId, null)).invited });
}
