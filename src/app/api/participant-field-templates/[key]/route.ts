import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { PORTAL_ACCESS_LEVELS } from "@/lib/portal-rules";
import { FIELD_AUDIENCES, FIELD_LEVELS } from "@/lib/registration-fields";
import { notFound } from "@/lib/org-scope";
import { templateScope } from "@/lib/template-scope";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ key: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  // The acting organization's template, or with ?level=app an app template (super-admin).
  const scope = await templateScope(req, user, true);
  if ("error" in scope) return scope.error;

  const { key } = await params;
  const decodedKey = decodeURIComponent(key);
  // Keys are unique per organization (organizations step 4); another organization's template doesn't exist here.
  const current = await prisma.participantFieldTemplate.findFirst({ where: { key: decodedKey, organizationId: scope.organizationId }, select: { id: true } });
  if (!current) return notFound();
  const body = await req.json();
  const { key: newKey, label, fieldType, options, defaultSurfaces, active, portalAccess, requiredInRegistration, audience, level, profileSection, portalSummary, memberListColumn, adultOptions } = body;
  if (requiredInRegistration !== undefined && typeof requiredInRegistration !== "boolean") {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  // Parent portal rule (child profiles) -- see PortalAccess in the schema.
  if (portalAccess !== undefined && !PORTAL_ACCESS_LEVELS.includes(portalAccess)) {
    return NextResponse.json({ error: "bad_portal_access" }, { status: 400 });
  }
  // Who the field is for + basic/detailed (slice 5 #1).
  if ((audience !== undefined && !FIELD_AUDIENCES.includes(audience)) || (level !== undefined && !FIELD_LEVELS.includes(level))) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  // Portal profile page (2026-10-22): the section key (null = by level) and the family overview switch.
  if ((profileSection !== undefined && profileSection !== null && !(typeof profileSection === "string" && /^s[a-z0-9]{2,24}$/.test(profileSection))) || (portalSummary !== undefined && typeof portalSummary !== "boolean") || (memberListColumn !== undefined && typeof memberListColumn !== "boolean")) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  // A select's own options for adults (2026-10-22); an empty list = the same as the options.
  if (adultOptions !== undefined && !(Array.isArray(adultOptions) && adultOptions.length <= 100 && adultOptions.every((o) => typeof o === "string" && o.length <= 200))) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  // Renaming only touches this org template -- it never retroactively
  // renames already-synced EventParticipantField rows (sync only adds
  // missing keys, same as everywhere else), so it's safe with no data
  // migration, unlike the event-scope rename in .../participant-fields/[fieldId].
  if (newKey !== undefined && newKey !== decodedKey) {
    if (typeof newKey !== "string" || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(newKey)) {
      return NextResponse.json({ error: "invalid_key" }, { status: 400 });
    }
    const conflict = await prisma.participantFieldTemplate.findFirst({ where: { key: newKey, organizationId: scope.organizationId }, select: { id: true } });
    if (conflict) {
      return NextResponse.json({ error: "key_taken" }, { status: 409 });
    }
  }

  const template = await prisma.participantFieldTemplate.update({
    where: { id: current.id },
    data: {
      ...(newKey !== undefined && newKey !== decodedKey && { key: newKey }),
      ...(label !== undefined && { label }),
      ...(fieldType !== undefined && { fieldType }),
      ...(options !== undefined && { options }),
      ...(defaultSurfaces !== undefined && { defaultSurfaces }),
      ...(active !== undefined && { active }),
      ...(portalAccess !== undefined && { portalAccess }),
      ...(requiredInRegistration !== undefined && { requiredInRegistration }),
      ...(audience !== undefined && { audience }),
      ...(level !== undefined && { level }),
      ...(profileSection !== undefined && { profileSection }),
      ...(portalSummary !== undefined && { portalSummary }),
      ...(memberListColumn !== undefined && { memberListColumn }),
      ...(adultOptions !== undefined && { adultOptions: adultOptions.length ? adultOptions : Prisma.DbNull }),
    },
  });

  // Lidé's own column order (Sloupce, 2026-12-18) follows the "Ve seznamu Členů" switch: on = added before the
  // events column, off = removed. Without an own order the switch alone decides.
  if (memberListColumn !== undefined && template.organizationId) {
    const orgId = template.organizationId;
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { peopleListColumns: true } });
    const cols = Array.isArray(org?.peopleListColumns) ? (org.peopleListColumns as unknown[]).filter((k): k is string => typeof k === "string") : null;
    if (cols) {
      const without = cols.filter((k) => k !== template.key);
      const at = without.indexOf("events");
      const next = memberListColumn ? (at >= 0 ? [...without.slice(0, at), template.key, ...without.slice(at)] : [...without, template.key]) : without;
      await prisma.organization.update({ where: { id: orgId }, data: { peopleListColumns: next } });
    }
  }

  return NextResponse.json(template);
}

// Deletes the org template only -- events that already synced this field
// keep their own EventParticipantField row (same as deleting a
// CategoryTemplate/ListTemplate doesn't touch events that already synced
// it), including its own `documents`/`import` surfaces and any
// customFieldValues already saved under this key.
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ key: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  // The acting organization's template, or with ?level=app an app template (super-admin).
  const scope = await templateScope(req, user, true);
  if ("error" in scope) return scope.error;

  const { key } = await params;
  // Another organization's template doesn't exist here.
  const current = await prisma.participantFieldTemplate.findFirst({ where: { key: decodeURIComponent(key), organizationId: scope.organizationId }, select: { id: true } });
  if (!current) return notFound();
  await prisma.participantFieldTemplate.delete({ where: { id: current.id } });

  return NextResponse.json({ ok: true });
}
