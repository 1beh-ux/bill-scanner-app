import { NextRequest, NextResponse } from "next/server";
import { profileCalculated } from "@/lib/calculated-display";
import { deletePerson, personDeletePreview } from "@/lib/person-delete";
import { ALLERGEN_CODES, cleanCodes } from "@/lib/kitchen/allergens";
import { dietCodesOf } from "@/lib/kitchen/server";
import { categoryFor, readPriceRules } from "@/lib/price-rules";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { decideChange, profileFieldLabels, readGuardians, setGuardians, updateProfile } from "@/lib/child-profile";
import { newPortalToken, portalUrl } from "@/lib/portal-gate";
import { leftData, profileValues, readStructure } from "@/lib/portal-rules";
import { personContexts } from "@/lib/person-contexts";
import { getActingOrgId, isOrgAdmin, notFound } from "@/lib/org-scope";
import { optionsFor } from "@/lib/registration-fields";

// Admin of the acting organization, and the person is in it (anyone else's person: 404).
async function requireAdmin(id: string): Promise<{ user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>; organizationId: string; error?: undefined } | { user?: undefined; organizationId?: undefined; error: NextResponse }> {
  const user = await getCurrentUser();
  if (!user) return { error: NextResponse.json({ error: "Not authenticated" }, { status: 401 }) };
  if (!isOrgAdmin(user)) return { error: NextResponse.json({ error: "admin_only" }, { status: 403 }) };
  const organizationId = await getActingOrgId(user);
  if (!(await prisma.child.findFirst({ where: { id, organizationId }, select: { id: true } }))) return { error: notFound() };
  return { user, organizationId };
}

// Admin child detail (/children/[id]): the whole profile (every org field, any
// portal access), guardians, linked events, pending changes, portal link.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { error, organizationId } = await requireAdmin(id);
  if (error) return error;
  const child = await prisma.child.findUnique({
    where: { id },
    include: {
      guardians: true,
      family: { select: { id: true, name: true } },
      participants: {
        select: {
          id: true,
          registrationStatus: true,
          active: true,
          portalNote: true,
          priceCategory: true,
          event: { select: { id: true, name: true, startDate: true, status: true, kind: true, membershipYear: true, registrationConnected: true, priceRules: true } },
        },
        orderBy: { event: { startDate: "desc" } },
      },
      changes: { where: { status: "pending" }, orderBy: { createdAt: "asc" } },
      emailLogs: { orderBy: { sentAt: "desc" }, take: 20, select: { id: true, email: true, status: true, errorMessage: true, sentAt: true, subject: true } },
      // Payers linked to this adult (Plátci -> Dospělý a kontakt), and their cars (Vozidla).
      authors: { select: { id: true, canonicalName: true } },
      vehicles: { where: { archivedAt: null }, select: { id: true, label: true } },
    },
  });
  if (!child) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const [templates, labels, org] = await Promise.all([
    // The parents' order (Pole → Portál), so the Osoba page shows the person as the portal does (2026-11-29).
    prisma.participantFieldTemplate.findMany({ where: { organizationId }, orderBy: [{ portalSortOrder: { sort: "asc", nulls: "last" } }, { label: "asc" }] }),
    profileFieldLabels(organizationId),
    prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { portalProfileSections: true } }),
  ]);
  const { portalToken, changes, participants, ...rest } = child;
  return NextResponse.json({
    ...rest,
    // Each registration with its price category's name (by its event's rules); the rules stay here.
    participants: participants.map(({ priceCategory, event: { priceRules, ...event }, ...p }) => {
      const rules = readPriceRules(priceRules);
      return { ...p, event, category: rules ? (categoryFor(rules, priceCategory, child.isAdult)?.label ?? null) : null };
    }),
    values: profileValues(child),
    // Calculated organization fields (2026-11-29): value + what from, shown read-only.
    calculated: profileCalculated(templates, child),
    fields: templates.map((t) => ({ key: t.key, label: t.label, fieldType: t.fieldType, options: optionsFor(t, child.isAdult), active: t.active, portalAccess: t.portalAccess, audience: t.audience, level: t.level, profileSection: t.profileSection })),
    // The Osoba page (2026-11-29): the organization's portal sections and the event contexts.
    // The one field structure (2026-11-30): Základní, Podrobné and the own sections, in order, with their level.
    sections: readStructure(org.portalProfileSections),
    contexts: await personContexts(child, profileValues(child)),
    pendingChanges: changes.map((c) => ({ ...c, childName: child.name, fieldLabel: labels[c.fieldKey] ?? c.fieldKey })),
    portalUrl: portalToken ? await portalUrl(portalToken) : null,
  });
}

// { values?: Record<key, string>, isAdult?: boolean, inactive?: boolean, leftNote?: string }
// -- built-ins + org fields (changed values are pushed); isAdult = adult member
// (slice 3 A); inactive = the admin's "Neaktivní" toggle (slice 8 #2, leftVia = admin).
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { error, organizationId } = await requireAdmin(id);
  if (error) return error;
  const body = await req.json();
  if (
    (body.values !== undefined && (!body.values || typeof body.values !== "object")) ||
    (body.isAdult !== undefined && typeof body.isAdult !== "boolean") ||
    (body.external !== undefined && typeof body.external !== "boolean") ||
    (body.inactive !== undefined && typeof body.inactive !== "boolean")
  ) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  if (!(await prisma.child.findUnique({ where: { id }, select: { id: true } }))) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (body.isAdult !== undefined) await prisma.child.update({ where: { id }, data: { isAdult: body.isAdult } });
  // An adult from outside the organization (2026-10-29).
  if (body.external !== undefined) await prisma.child.update({ where: { id }, data: { external: body.external } });
  // Kuchyně (2026-10-28): an adult's allergens, diet flags and note (known codes only).
  if (body.allergens !== undefined || body.dietFlags !== undefined || body.dietNote !== undefined) {
    await prisma.child.update({
      where: { id },
      data: {
        ...(body.allergens !== undefined && { allergens: cleanCodes(body.allergens, ALLERGEN_CODES) }),
        ...(body.dietFlags !== undefined && { dietFlags: cleanCodes(body.dietFlags, await dietCodesOf(organizationId)) }),
        ...(body.dietNote !== undefined && { dietNote: typeof body.dietNote === "string" ? body.dietNote.trim().slice(0, 1000) || null : null }),
      },
    });
  }
  if (body.inactive !== undefined) await prisma.child.update({ where: { id }, data: leftData(body.inactive, "admin", body.leftNote) });
  const changed = body.values ? await updateProfile(id, body.values as Record<string, string>) : [];
  return NextResponse.json({ ok: true, changed });
}

// action: "guardians" { guardians } (replace the profile's guardians),
// "token" { regenerate?: boolean } (the link; created when missing, replaced on
// regenerate -- the old link and every device's cookie die at once), or
// "decide" { changeId, accept } (a pending parent change).
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, error } = await requireAdmin(id);
  if (error) return error;
  const body = await req.json();
  const child = await prisma.child.findUnique({ where: { id }, select: { id: true, portalToken: true } });
  if (!child) return NextResponse.json({ error: "not_found" }, { status: 404 });

  if (body.action === "guardians") {
    const guardians = readGuardians(body.guardians);
    if (!guardians) return NextResponse.json({ error: "bad_guardians" }, { status: 400 });
    await setGuardians(id, guardians);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "token") {
    let token = child.portalToken;
    if (!token || body.regenerate === true) {
      token = newPortalToken();
      await prisma.child.update({ where: { id }, data: { portalToken: token, portalGateFailures: 0, portalGateWindowStart: null } });
    }
    return NextResponse.json({ url: await portalUrl(token) });
  }

  if (body.action === "decide") {
    const change = await prisma.childChange.findFirst({ where: { id: String(body.changeId), childId: id } });
    if (!change) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const ok = await decideChange(change.id, body.accept === true, user.id);
    return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "already_decided" }, { status: 409 });
  }

  return NextResponse.json({ error: "bad_request" }, { status: 400 });
}

// Smazat osobu (2026-11-29): ?preview=1 lists what goes with the person; without it deletes them and all of it.
// Organization admins only (requireAdmin), body { confirm: true } so a stray request can't delete.
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { error } = await requireAdmin(id);
  if (error) return error;
  const preview = await personDeletePreview(id);
  if (!preview) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (req.nextUrl.searchParams.get("preview") === "1") return NextResponse.json({ preview });
  const body = await req.json().catch(() => ({}));
  if (body?.confirm !== true) return NextResponse.json({ error: "confirm_required", preview }, { status: 400 });
  await deletePerson(id);
  return NextResponse.json({ ok: true });
}
