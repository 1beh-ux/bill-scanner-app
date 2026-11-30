import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getActingOrgId, isOrgAdmin } from "@/lib/org-scope";
import { profileValues, readProfileSections } from "@/lib/portal-rules";
import { updateProfile } from "@/lib/child-profile";
import { planProfileImport, type ImportMap } from "@/lib/profile-import";

// Pole → Nástroje → Import údajů do profilů (src/lib/profile-import.ts). Organization admins only.
// { action: "fields" } → the organization fields; { action: "plan" | "apply", rows, map, clearOthers } → the plan
// (apply writes exactly the planned changes + clears and returns the plan it applied).
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!isOrgAdmin(user)) return NextResponse.json({ error: "admin_only" }, { status: 403 });
  const organizationId = await getActingOrgId(user);
  const body = await req.json().catch(() => ({}));
  const fields = await prisma.participantFieldTemplate.findMany({
    where: { organizationId, active: true, NOT: { fieldType: { in: ["calculated", "image"] } } },
    orderBy: [{ portalSortOrder: { sort: "asc", nulls: "last" } }, { label: "asc" }],
    select: { key: true, label: true, fieldType: true, options: true, level: true, profileSection: true, portalAccess: true },
  });
  if (body.action === "fields") {
    // With the sections, so the picker groups fields as everywhere else (2026-11-30).
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { portalProfileSections: true } });
    return NextResponse.json({ fields, sections: readProfileSections(org.portalProfileSections).map((x) => ({ key: x.key, label: x.label })) });
  }
  if (body.action !== "plan" && body.action !== "apply") return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const rows: string[][] = Array.isArray(body.rows) ? body.rows.slice(0, 5000).map((r: unknown) => (Array.isArray(r) ? r.map((c) => String(c ?? "")) : [])) : [];
  const m = (body.map ?? {}) as Record<string, unknown>;
  const idx = (v: unknown) => (typeof v === "number" && v >= 0 ? v : undefined);
  const map: ImportMap = {
    name: idx(m.name), first: idx(m.first), last: idx(m.last), dob: idx(m.dob),
    fields: Object.fromEntries(Object.entries((m.fields ?? {}) as Record<string, unknown>).filter(([k, v]) => typeof v === "number" && fields.some((f) => f.key === k)).map(([k, v]) => [k, v as number])),
    // A value set by hand for every matched person, and the person picked for an ambiguous name (2026-11-30).
    manual: Object.fromEntries(Object.entries((m.manual ?? {}) as Record<string, unknown>).filter(([k, v]) => typeof v === "string" && fields.some((f) => f.key === k)).map(([k, v]) => [k, (v as string).slice(0, 500)])),
    // Other identifying columns: e-mail, phone, or any organization field (2026-11-30).
    match: Array.isArray(m.match) ? (m.match as unknown[]).flatMap((x) => {
      const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
      return typeof o.col === "number" && o.col >= 0 && typeof o.key === "string" && (o.key === "email" || o.key === "phone" || fields.some((f) => f.key === o.key)) ? [{ col: o.col, key: o.key }] : [];
    }).slice(0, 10) : [],
    picks: Object.fromEntries(Object.entries((m.picks ?? {}) as Record<string, unknown>).filter(([r, v]) => /^\d+$/.test(r) && typeof v === "string").map(([r, v]) => [Number(r), v as string])),
  };
  if (map.name === undefined && map.first === undefined && map.last === undefined && !map.match?.length) return NextResponse.json({ error: "no_name_column" }, { status: 400 });
  const children = await prisma.child.findMany({ where: { organizationId }, select: { id: true, name: true, dateOfBirth: true, firstName: true, lastName: true, fieldValues: true, guardians: { select: { email: true, phone: true } } } });
  const emailKeys = fields.filter((f) => f.fieldType === "email").map((f) => f.key);
  const phoneKeys = fields.filter((f) => f.fieldType === "phone").map((f) => f.key);
  const people = children.map((c) => {
    const values = profileValues(c);
    return {
      id: c.id,
      name: c.name,
      dateOfBirth: c.dateOfBirth,
      values,
      // The person's own e-mail / phone fields and their guardians' (an adult's first contact row is their own).
      ids: {
        email: [...c.guardians.map((g) => g.email), ...emailKeys.map((k) => values[k] ?? "")].filter(Boolean),
        phone: [...c.guardians.map((g) => g.phone ?? ""), ...phoneKeys.map((k) => values[k] ?? "")].filter(Boolean),
      },
    };
  });
  const plan = planProfileImport(rows, map, fields, people, body.clearOthers === true);
  if (body.action === "apply") {
    for (const r of plan.rows) if (r.personId && r.changes.length) await updateProfile(r.personId, Object.fromEntries(r.changes.map((c) => [c.key, c.to])));
    for (const c of plan.cleared) await updateProfile(c.personId, Object.fromEntries(c.keys.map((k) => [k, ""])));
  }
  return NextResponse.json({ plan, applied: body.action === "apply" });
}
