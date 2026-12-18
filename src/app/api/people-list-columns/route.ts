import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getActingOrgId, isOrgAdmin } from "@/lib/org-scope";

// Lidé → Sloupce (2026-12-18): the list's columns in order, or null = back to the default. The fields' "Ve seznamu
// Členů" switch (Pole / Šablony) follows: on for the shown fields, off for the rest -- one truth for both places.
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!isOrgAdmin(user)) return NextResponse.json({ error: "admin_only" }, { status: 403 });
  const organizationId = await getActingOrgId(user);
  const b = ((await req.json().catch(() => null)) ?? {}) as { keys?: unknown };
  const keys = Array.isArray(b.keys) ? [...new Set(b.keys.filter((k): k is string => typeof k === "string" && k.length <= 80))].slice(0, 80) : null;
  await prisma.$transaction([
    prisma.organization.update({ where: { id: organizationId }, data: { peopleListColumns: keys ?? Prisma.DbNull } }),
    ...(keys
      ? [
          prisma.participantFieldTemplate.updateMany({ where: { organizationId, key: { in: keys } }, data: { memberListColumn: true } }),
          prisma.participantFieldTemplate.updateMany({ where: { organizationId, key: { notIn: keys } }, data: { memberListColumn: false } }),
        ]
      : []),
  ]);
  return NextResponse.json({ ok: true });
}
