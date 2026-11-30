import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getActingOrgId, isOrgAdmin, requireOrgAdminEvent } from "@/lib/org-scope";
import { requireAnyModuleAccess } from "@/lib/module-access";
import { readProfileSections } from "@/lib/portal-rules";
import { readViews } from "@/lib/person-view";

// The one person view (2026-11-30, src/lib/person-view.ts).
// GET ?eventId= : what the page needs besides the person -- the organization's fields with their sections, level,
//   portal access and order (one order for everything = what parents see), the sections, and the view settings
//   (organization + this event's override). Anyone with access to the event; without an event: organization admins.
// PUT { scope: "org" | "event", eventId?, views }: saves the settings -- organization admins.
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const eventId = req.nextUrl.searchParams.get("eventId");
  let organizationId: string;
  let eventViews: unknown = null;
  if (eventId) {
    const denied = await requireAnyModuleAccess(user, eventId, ["participants", "health", "mail"]);
    if (denied) return denied;
    const e = await prisma.event.findUniqueOrThrow({ where: { id: eventId }, select: { organizationId: true, personViews: true } });
    organizationId = e.organizationId;
    eventViews = e.personViews;
  } else {
    if (!isOrgAdmin(user)) return NextResponse.json({ error: "admin_only" }, { status: 403 });
    organizationId = await getActingOrgId(user);
  }
  const [org, templates] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { portalProfileSections: true, personViews: true } }),
    prisma.participantFieldTemplate.findMany({
      where: { organizationId, active: true },
      orderBy: [{ portalSortOrder: { sort: "asc", nulls: "last" } }, { label: "asc" }],
      select: { key: true, label: true, fieldType: true, options: true, level: true, profileSection: true, portalAccess: true, audience: true },
    }),
  ]);
  return NextResponse.json({
    templates,
    sections: readProfileSections(org.portalProfileSections).map((s) => ({ key: s.key, label: s.label })),
    orgViews: readViews(org.personViews),
    eventViews: readViews(eventViews),
    isAdmin: isOrgAdmin(user),
  });
}

export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const views = readViews(body.views);
  if (body.scope === "event" && typeof body.eventId === "string") {
    const r = await requireOrgAdminEvent(body.eventId);
    if ("error" in r) return r.error;
    await prisma.event.update({ where: { id: body.eventId }, data: { personViews: views } });
    return NextResponse.json({ ok: true, views });
  }
  if (!isOrgAdmin(user)) return NextResponse.json({ error: "admin_only" }, { status: 403 });
  await prisma.organization.update({ where: { id: await getActingOrgId(user) }, data: { personViews: views } });
  return NextResponse.json({ ok: true, views });
}
