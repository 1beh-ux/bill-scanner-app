import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getActingOrgId, isOrgAdmin } from "@/lib/org-scope";
import { readProfileSections, readStructure } from "@/lib/portal-rules";

// The one field structure (2026-11-30): every section in order -- Základní, Podrobné (named as the organization
// wants) and the own ones, each with its level. `sections` = the own ones (older callers), `structure` = all.
// Reading: anyone in the organization; changing: organization admins.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: await getActingOrgId(user) }, select: { portalProfileSections: true } });
  return NextResponse.json({ sections: readProfileSections(org.portalProfileSections), structure: readStructure(org.portalProfileSections) });
}

/**
 * { structure }: the whole structure in order (Pole → Struktura, the person page's section order).
 * { sections }: only the own sections (older screens) -- Základní / Podrobné keep their names and places.
 * A section left out is gone (its fields go back to Základní / Podrobné by their level). A section's level is
 * applied to its fields (the field's level follows its section).
 */
export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!isOrgAdmin(user)) return NextResponse.json({ error: "admin_only" }, { status: 403 });
  const organizationId = await getActingOrgId(user);
  const body = (await req.json().catch(() => ({}))) as { sections?: unknown; structure?: unknown };
  const current = readStructure((await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { portalProfileSections: true } })).portalProfileSections);
  let items: unknown[];
  if (Array.isArray(body.structure)) items = body.structure;
  else {
    // Own sections only: keep Základní / Podrobné where they are, the own ones after them in the new order.
    const own = readProfileSections(body.sections);
    items = [...current.filter((s) => s.builtin), ...own.map((s) => ({ ...s, level: current.find((c) => c.key === s.key)?.level ?? s.level }))];
  }
  const structure = readStructure(items);
  const stored = structure.map((s) => (s.builtin ? { key: s.key, label: s.label } : { key: s.key, label: s.label, level: s.level }));
  await prisma.organization.update({ where: { id: organizationId }, data: { portalProfileSections: stored } });
  // The field's level follows its section.
  for (const s of structure.filter((x) => !x.builtin)) {
    await prisma.participantFieldTemplate.updateMany({ where: { organizationId, profileSection: s.key, NOT: { level: s.level } }, data: { level: s.level } });
  }
  return NextResponse.json({ sections: readProfileSections(stored), structure });
}
