// Parent portal, server side (docs/registration-portal-spec.md G, slice 3 B):
import { profileCalculated } from "@/lib/calculated-display";
import { detailsDocuments } from "@/lib/details-documents";
import { Prisma } from "@/generated/prisma";
import { ticketFormFields } from "@/lib/ticket-fields-server";
// resolving the token + birth-date cookie, what the portal shows, and the
// portal registration. A token is either a child's (that child only) or a
// family's (every member). The portal only mirrors: it shows only what the
// e-mails/documents also carried (payment details appear once the acceptance
// assigned a variable symbol).
import { NextResponse } from "next/server";
import { cookies, headers } from "next/headers";
import { hostAllowsPortal, resolvePublicHost } from "@/lib/public-host";
import { prisma } from "@/lib/prisma";
import { gateCookieName, gateCookieValid, portalSecret } from "@/lib/portal-gate";
import {
  BUILTIN_PORTAL_ACCESS,
  GUARDIANS_PORTAL_ACCESS,
  GUARDIANS_CHANGE_KEY,
  PROFILE_BUILTINS,
  familyContacts,
  isEligible,
  profileValues,
  readEligibility,
  type PortalAccessLevel, readProfileSections, readStructure, sectionOf, PROFILE_CATEGORY_KEY, readProfileCategory, type ProfileCategory } from "@/lib/portal-rules";
import { eligibilityFacts, profileFieldLabels, proposeChange, updateProfile } from "@/lib/child-profile";
import { buildVariableSymbol, effectivePriceCzk, fieldTextValues, isMember, resolvePaymentQrImage } from "@/lib/document-variables";
import { readParticipantLayout, resolvePortalLayout } from "@/lib/participant-layout";
import { eventSender } from "@/lib/auto-accept";
import { allowedCategories, categoryFor, categoryFromAnswer, derivesCategory, readPriceRules, type PriceRules } from "@/lib/price-rules";
import { withMembers } from "@/lib/children";
import { documentDisplayName, type DocumentTypeData } from "@/lib/mail-reply-template";
import { fullNameFrom } from "@/lib/participant-name";
import { countsAsReceived, docState, registrationState, requiredEmpty } from "@/lib/registration-status";
import { profileDocuments, type ProfileDoc, isTickOnly } from "@/lib/person-documents";
import { memberFormFields, readAudience, validateSubmission } from "@/lib/public-registration";
import { appliesTo, optionsFor, askedNow, askedLater, askedFields, askedMissing, checkAnswers, needsReviewTick, routeAnswers, type FieldLevel, type TemplateRule } from "@/lib/registration-fields";
import { guardianExtra, readGuardianSettings } from "@/lib/guardian-fields";
import { orderCap, remaining } from "@/lib/tickets";
import { eventSaleSetup, publicTableInfo, soldCounts } from "@/lib/tickets-server";

const loadChild = (token: string) => prisma.child.findUnique({ where: { portalToken: token }, include: { guardians: true } });
export type PortalChild = NonNullable<Awaited<ReturnType<typeof loadChild>>>;

/** Who a portal link shows: one child (child token) or every member of a family (family token). */
export type PortalScope = {
  kind: "child" | "family";
  id: string;
  // Cookie name + HMAC subject: the child id (as in slice 2), or "f_<familyId>".
  subject: string;
  name: string;
  // The family's / person's organization: the portal shows only its events and fields.
  organizationId: string;
  members: PortalChild[];
  gateFailures: number;
  gateWindowStart: Date | null;
};

/** Token -> scope, or null. Child tokens first (existing links keep working). */
export async function loadScope(token: string): Promise<PortalScope | null> {
  if (token.length < 32) return null;
  const child = await loadChild(token);
  if (child) {
    return { kind: "child", id: child.id, subject: child.id, name: child.name, organizationId: child.organizationId, members: [child], gateFailures: child.portalGateFailures, gateWindowStart: child.portalGateWindowStart };
  }
  const family = await prisma.family.findUnique({
    where: { portalToken: token },
    include: { members: { include: { guardians: true }, orderBy: [{ isAdult: "desc" }, { dateOfBirth: "asc" }, { name: "asc" }] } },
  });
  if (!family || family.members.length === 0) return null;
  return {
    kind: "family",
    id: family.id,
    subject: `f_${family.id}`,
    name: family.name,
    organizationId: family.organizationId,
    members: family.members,
    gateFailures: family.portalGateFailures,
    gateWindowStart: family.portalGateWindowStart,
  };
}

/** The admin's preview (2026-11-29): a person (child id) or a family ("f_<familyId>") as its portal shows them. */
export async function loadScopeById(target: string): Promise<PortalScope | null> {
  if (target.startsWith("f_")) {
    const family = await prisma.family.findUnique({
      where: { id: target.slice(2) },
      include: { members: { include: { guardians: true }, orderBy: [{ isAdult: "desc" }, { dateOfBirth: "asc" }, { name: "asc" }] } },
    });
    if (!family || family.members.length === 0) return null;
    return { kind: "family", id: family.id, subject: `f_${family.id}`, name: family.name, organizationId: family.organizationId, members: family.members, gateFailures: family.portalGateFailures, gateWindowStart: family.portalGateWindowStart };
  }
  const child = await prisma.child.findUnique({ where: { id: target }, include: { guardians: true } });
  return child ? { kind: "child", id: child.id, subject: child.id, name: child.name, organizationId: child.organizationId, members: [child], gateFailures: child.portalGateFailures, gateWindowStart: child.portalGateWindowStart } : null;
}

/**
 * Token -> scope, or the error response. Unknown token = a bare 404 (no hint
 * whether it ever existed). `gated`: also require this device's birth-date
 * cookie for the CURRENT token (every data endpoint does).
 */
export async function portalScope(token: string, gated: boolean): Promise<{ scope: PortalScope; error?: undefined } | { scope?: undefined; error: NextResponse }> {
  const secret = portalSecret();
  if (!secret) return { error: NextResponse.json({ error: "portal_not_configured" }, { status: 503 }) };
  const scope = await loadScope(token);
  // Every /api/portal route comes through here: on a public host that isn't a portal host of this
  // family's organization (or an unknown host) the token doesn't exist.
  if (!scope || !hostAllowsPortal(await resolvePublicHost(await headers()), scope.organizationId)) return { error: NextResponse.json({ error: "not_found" }, { status: 404 }) };
  if (gated) {
    // The cookie (top-level) or the x-portal-gate header (embedded in an iframe) -- the same signed value.
    const value = (await cookies()).get(gateCookieName(scope.subject))?.value ?? (await headers()).get("x-portal-gate") ?? undefined;
    if (!gateCookieValid(value, scope.subject, token, secret)) return { error: NextResponse.json({ error: "gate" }, { status: 401 }) };
  }
  return { scope };
}

/** The member a request is about: `memberId` must be in the scope; a one-person scope needs none. */
export function scopeMember(scope: PortalScope, memberId: unknown): PortalChild | null {
  if (typeof memberId === "string") return scope.members.find((m) => m.id === memberId) ?? null;
  return scope.members.length === 1 ? scope.members[0] : null;
}

/** Stores the gate throttle counter on the child or the family. */
export async function saveGateThrottle(scope: PortalScope, failures: number, windowStart: Date | null): Promise<void> {
  const data = { portalGateFailures: failures, portalGateWindowStart: windowStart };
  if (scope.kind === "child") await prisma.child.update({ where: { id: scope.id }, data });
  else await prisma.family.update({ where: { id: scope.id }, data });
}

/** Org fields a parent may see, with their access level (hidden + inactive ones never leave the server). */
export async function visibleTemplates(organizationId: string) {
  const templates = await prisma.participantFieldTemplate.findMany({ where: { organizationId, active: true, portalAccess: { not: "hidden" } }, orderBy: [{ portalSortOrder: { sort: "asc", nulls: "last" } }, { label: "asc" }] });
  return templates;
}

/** Access level per profile key a parent may touch (built-ins + visible org fields). */
export async function portalAccessMap(organizationId: string): Promise<Map<string, PortalAccessLevel>> {
  const map = new Map<string, PortalAccessLevel>(Object.keys(PROFILE_BUILTINS).map((k) => [k, BUILTIN_PORTAL_ACCESS]));
  for (const t of await visibleTemplates(organizationId)) map.set(t.key, t.portalAccess);
  return map;
}

/** Active org templates by key -- what an event field marked "Vyžadovat při přihlášce" resolves against (slice 5 #2). */
export async function templateRules(organizationId: string): Promise<Map<string, TemplateRule>> {
  // In the parents' order (askedFields lists profile fields by it).
  return new Map((await prisma.participantFieldTemplate.findMany({ where: { organizationId, active: true }, orderBy: [{ portalSortOrder: { sort: "asc", nulls: "last" } }, { label: "asc" }] })).map((t) => [t.key, t]));
}

/** The events' fields marked "Vyžadovat při přihlášce", in the event's field order. */
export const requiredEventFields = (eventIds: string[]) =>
  eventIds.length
    ? prisma.eventParticipantField.findMany({
        // Marked "Vyžadovat", or with its own question settings (Pole -> Formulář; askedFields decides from them).
        where: { eventId: { in: eventIds }, active: true, kind: "custom", OR: [{ requiredOnRegistration: true }, { formConfig: { not: Prisma.DbNull } }] },
        orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
      })
    : Promise.resolve([]);

/** A profile as the parent sees it: live values, a pending proposal instead where there is one. */
const shownValues = (child: PortalChild, pending: { childId: string; fieldKey: string; newValue: string | null }[]) => ({
  ...profileValues(child),
  ...Object.fromEntries(pending.filter((c) => c.childId === child.id && c.fieldKey !== GUARDIANS_CHANGE_KEY).map((c) => [c.fieldKey, c.newValue ?? ""])),
});

/**
 * The registration step (slice 5 #3) of one person for one event: the asked
 * fields, profile ones pre-filled with what the parent sees, event questions
 * empty; + whether the "Údaje jsou aktuální" tick is needed.
 */
function registrationStep(eventFields: Awaited<ReturnType<typeof requiredEventFields>>, rules: Map<string, TemplateRule>, child: PortalChild, shown: Record<string, string>, later = false) {
  // Two-step events: only the basic profile fields now, the rest after acceptance (askedNow).
  const asked = askedNow(askedFields(eventFields, rules, child.isAdult), later);
  return { asked, fields: asked.map((f) => ({ ...f, value: f.source === "profile" ? (shown[f.key] ?? "") : "" })), reviewTick: needsReviewTick(asked, shown) };
}

const startOfToday = () => new Date(new Date().toISOString().slice(0, 10));

/**
 * Events open for registration right now -- open in the portal, connected (or
 * a membership year), before the deadline -- each with the members who may
 * still register (eligible, not registered yet). Events nobody can take are left out.
 */
export async function availableEvents(organizationId: string, memberIds: string[]) {
  const [events, facts, registered, adults] = await Promise.all([
    prisma.event.findMany({
      where: {
        // The family's own organization's events only.
        organizationId,
        portalOpen: true,
        // Only while its Rodičovský portál switch is on (src/lib/module-kinds.ts).
        modules: { some: { moduleKey: "portal", enabled: true } },
        status: "active",
        // Never a test event in a family's portal.
        isTest: false,
        OR: [{ registrationConnected: true }, { kind: "membership" }],
        AND: [{ OR: [{ registrationDeadline: null }, { registrationDeadline: { gte: startOfToday() } }] }],
      },
      orderBy: { startDate: "asc" },
    }),
    eligibilityFacts(organizationId, memberIds),
    prisma.participant.findMany({ where: { childId: { in: memberIds } }, select: { eventId: true, childId: true } }),
    prisma.child.findMany({ where: { id: { in: memberIds }, isAdult: true }, select: { id: true } }),
  ]);
  const taken = new Set(registered.map((r) => `${r.eventId}:${r.childId}`));
  const adultIds = new Set(adults.map((a) => a.id));
  // "Koho lze přihlásit: jen děti" (the public form's setting) holds in the portal too.
  const audienceOk = (e: (typeof events)[number], childId: string) => readAudience(e.publicAudience) !== "children" || !adultIds.has(childId);
  return events
    .map((e) => ({ event: e, memberIds: facts.filter((f) => !taken.has(`${e.id}:${f.childId}`) && audienceOk(e, f.childId) && isEligible(readEligibility(e.eligibility), f)).map((f) => f.childId) }))
    .filter((a) => a.memberIds.length > 0);
}

/** The profile's fields with "Cenová kategorie" put at its place (before the first field ordered after it), when shown. */
function withCategory<F extends { key: string; value: string }>(rows: { order: number | null; f: F }[], place: ProfileCategory, value: string, label: string): F[] {
  const fields = rows.map((r) => r.f);
  if (!place.show) return fields;
  const at = rows.findIndex((r) => (r.order ?? Number.MAX_SAFE_INTEGER) > place.order);
  const level: FieldLevel = place.section === "detailed" ? "detailed" : "basic";
  const category = { ...fields[0], key: PROFILE_CATEGORY_KEY, label, access: "read" as PortalAccessLevel, fieldType: "text", options: null, level, section: place.section, summary: false, value, pending: null, requiredBy: null } as unknown as F;
  return at < 0 ? [...fields, category] : [...fields.slice(0, at), category, ...fields.slice(at)];
}

/** Everything the portal shows for a scope (after the gate). */
export async function portalData(scope: PortalScope) {
  const memberIds = scope.members.map((m) => m.id);
  const [templates, labels, pending, available, participations, rules, org] = await Promise.all([
    visibleTemplates(scope.organizationId),
    profileFieldLabels(scope.organizationId),
    prisma.childChange.findMany({ where: { childId: { in: memberIds }, status: "pending" } }),
    availableEvents(scope.organizationId, memberIds),
    prisma.participant.findMany({
      where: { childId: { in: memberIds } },
      include: { event: true, guardians: true, documents: { orderBy: { receivedAt: "desc" } } },
      orderBy: { event: { startDate: "desc" } },
    }),
    templateRules(scope.organizationId),
    prisma.organization.findUniqueOrThrow({ where: { id: scope.organizationId }, select: { portalProfileSections: true, profileCategory: true, guardianProps: true } }),
  ]);
  // The profile page's own sections after Základní / Podrobné údaje (2026-10-22).
  const sections = readProfileSections(org.portalProfileSections);
  // "Cenová kategorie" on the profile, where Šablony -> Pořadí polí pro rodiče puts it (2026-10-27).
  const categoryPlace = readProfileCategory(org.profileCategory);
  const today = startOfToday();
  const isCurrent = (e: { status: string; endDate: Date }) => e.status === "active" && e.endDate >= today;
  // Upcoming/current registrations only of events using the module; the rest is history.
  const isShown = (p: (typeof participations)[number]) => isCurrent(p.event) && (p.event.registrationConnected || p.event.kind === "membership");
  // The required fields (slice 5 #2) of open events and of the shown registrations' events, in one go.
  const [eventFields, fromProfile] = await Promise.all([
    requiredEventFields([...new Set([...available.map((a) => a.event.id), ...participations.filter(isShown).map((p) => p.eventId)])]),
    // Document types the person's permanent documents cover (slice 6 #4).
    profileDocuments(participations),
  ]);
  const cards = new Map<string, Promise<EventCard>>();

  const members = [];
  for (const child of scope.members) {
    // Calculated fields carry their value too (2026-11-29), e.g. for the family overview.
    const values = { ...profileValues(child), ...Object.fromEntries(Object.entries(profileCalculated(templates, child)).map(([k, v]) => [k, v.value])) };
    const pendingBy = new Map(pending.filter((c) => c.childId === child.id).map((c) => [c.fieldKey, c.newValue ?? ""]));
    // Only the fields for this person (slice 5 #1: children / adults / both).
    const mine = templates.filter((t) => appliesTo(t.audience, child.isAdult));
    const own = participations.filter((p) => p.childId === child.id);
    const current = own.filter(isShown);
    // Profile fields an upcoming registration requires (slice 5 #4) -> that event's name.
    const requiredBy = new Map<string, string>();
    for (const p of current) {
      for (const f of askedFields(eventFields.filter((x) => x.eventId === p.eventId), rules, child.isAdult)) {
        // Only a REQUIRED question (an optional one -- Formulář "Povinné" off -- or a calculated one is never "needed").
        if (f.source === "profile" && f.required !== false && f.fieldType !== "calculated" && !requiredBy.has(f.key)) requiredBy.set(f.key, p.event.name);
      }
    }
    // section: basic / detailed / an organization section key; summary: on the family overview.
    const field = (key: string, access: PortalAccessLevel, fieldType: string, options: unknown, level: FieldLevel, section: string, summary: boolean) => ({
      key,
      label: labels[key] ?? key,
      access,
      fieldType,
      options,
      level,
      section,
      summary,
      value: values[key] ?? "",
      pending: pendingBy.has(key) ? pendingBy.get(key)! : null,
      requiredBy: requiredBy.get(key) ?? null,
    });
    // For the status filter (slice 4 #3): the person's profile, not the registration.
    const person = {
      requiredEmpty: requiredEmpty(mine.filter((t) => t.requiredInRegistration).map((t) => t.key), values),
      pendingChange: pendingBy.size > 0,
    };

    const registrations = [];
    for (const p of current) {
      // Slice 5 #5: also an empty field this event requires of this person.
      const asked = askedFields(eventFields.filter((x) => x.eventId === p.eventId), rules, child.isAdult);
      const own = (p.customFieldValues as Record<string, string> | null) ?? {};
      // Two-step events: after acceptance, the rest of the asked fields on the card ("Doplňte údaje").
      const shownNow = shownValues(child, pending);
      const later = p.event.detailsAfterAcceptance && p.registrationStatus === "accepted" ? askedLater(asked, true) : [];
      const details = later.length
        ? { fields: later.map((f) => ({ ...f, value: f.source === "profile" ? (shownNow[f.key] ?? "") : (own[f.key] ?? "") })), missing: later.filter((f) => !(f.source === "profile" ? shownNow[f.key] : own[f.key])?.trim()).length }
        : null;
      registrations.push({ ...(await registrationCard(p, child.isAdult, cards, { ...person, requiredEmpty: person.requiredEmpty || askedMissing(asked, values, own) }, fromProfile.get(p.id) ?? [])), details });
    }

    members.push({
      id: child.id,
      name: child.name,
      isAdult: child.isAdult,
      // "Už nebude chodit" (slice 8 #2): inactive since.
      leftAt: child.leftAt,
      leftNote: child.leftNote,
      profile: {
        fields: [
          ...Object.keys(PROFILE_BUILTINS).map((k) => field(k, BUILTIN_PORTAL_ACCESS, k === "datum_narozeni" ? "date" : "text", null, "basic", "basic", true)),
          ...withCategory(
            mine.map((t) => ({ order: t.portalSortOrder, f: field(t.key, t.portalAccess, t.fieldType, optionsFor(t, child.isAdult), t.level, sectionOf(t, sections), t.portalSummary) })),
            categoryPlace,
            // The categories of the current registrations (read only), e.g. "Registrace 2027: Dítě registrované na oddíl".
            current
              .map((p) => {
                const rules = readPriceRules(p.event.priceRules);
                const label = rules ? categoryFor(rules, p.priceCategory, child.isAdult)?.label : null;
                return label ? `${p.event.name}: ${label}` : null;
              })
              .filter(Boolean)
              .join(" · "),
            labels[PROFILE_CATEGORY_KEY] ?? "Cenová kategorie"
          ),
        ],
        guardians: child.guardians.map((g) => ({ name: g.name, email: g.email, relationship: g.relationship, phone: g.phone, receivesCommunications: g.receivesCommunications, extra: guardianExtra(g.extra) })),
        // The parent's proposed list while it waits for approval (live list above still gets the e-mails).
        guardiansPending: pendingBy.has(GUARDIANS_CHANGE_KEY) ? JSON.parse(pendingBy.get(GUARDIANS_CHANGE_KEY)!) : null,
        guardiansAccess: GUARDIANS_PORTAL_ACCESS,
        // The organization's own guardian fields (2026-11-26), asked for every guardian.
        guardianFields: readGuardianSettings(org.guardianProps).fields,
      },
      registrations,
      history: own
        .filter((p) => !isCurrent(p.event))
        .map((p) => ({ id: p.id, name: p.event.name, publicTitle: p.event.publicTitle, startDate: p.event.startDate, endDate: p.event.endDate, kind: p.event.kind, membershipYear: p.event.membershipYear, status: p.registrationStatus })),
    });
  }

  return {
    kind: scope.kind,
    name: scope.name,
    members,
    profileSections: sections,
    // The one field structure (2026-11-30): the sections' order and names, Základní / Podrobné included.
    structure: readStructure(org.portalProfileSections),
    // A family's contacts, each once (an adult member's own e-mail = that member).
    contacts: scope.kind === "family" ? familyContacts(scope.members).map((g) => ({ name: g.name, email: g.email, phone: g.phone, member: g.member })) : [],
    // "Přidat člena rodiny" (slice 8 #1): family links only.
    addMember: scope.kind === "family" ? { fields: memberFormFields(templates) } : null,
    // Veřejné akce on sale in the portal (docs/public-event-tickets-spec.md): adults only, the order isn't tied to the person.
    tickets: await portalTicketEvents(scope),
    available: await Promise.all(
      available.map(async ({ event: e, memberIds }) => ({
        id: e.id,
        name: e.name,
        publicTitle: e.publicTitle,
        startDate: e.startDate,
        endDate: e.endDate,
        registrationDeadline: e.registrationDeadline,
        kind: e.kind,
        membershipYear: e.membershipYear,
        location: e.location,
        info: e.portalInfo,
        memberIds,
        pricing: await registrationPricing(e, scope.members.filter((m) => memberIds.includes(m.id))),
        // Per member: the event's required fields to fill in when registering (slice 5 #3).
        steps: Object.fromEntries(
          scope.members
            .filter((m) => memberIds.includes(m.id))
            .map((m) => {
              const { fields, reviewTick } = registrationStep(eventFields.filter((f) => f.eventId === e.id), rules, m, shownValues(m, pending), e.detailsAfterAcceptance);
              return [m.id, { fields, reviewTick }];
            })
        ),
      }))
    ),
  };
}

/** The event's "Oddíl" select (price rules oddilFieldKey), when the event has that field. */
export async function oddilField(eventId: string, rules: PriceRules | null) {
  if (!rules?.oddilFieldKey) return null;
  const f = await prisma.eventParticipantField.findFirst({ where: { eventId, key: rules.oddilFieldKey, active: true, fieldType: "select" } });
  const options = Array.isArray(f?.options) ? f.options.filter((o): o is string => typeof o === "string") : [];
  return f && options.length ? { key: f.key, label: f.label, options } : null;
}

/**
 * What the registration form needs for the live price (src/lib/price-rules.ts
 * previewPrices): the rules (or today's two prices), how many of the household
 * are already registered, and per member whether they count as a member and
 * which categories they may pick. The stored price is computed live later.
 */
async function registrationPricing(
  e: Awaited<ReturnType<typeof prisma.event.findUniqueOrThrow>>,
  members: PortalChild[]
) {
  const rules = readPriceRules(e.priceRules);
  const event = await withMembers(e);
  const familyId = members[0]?.familyId ?? null;
  const alreadyRegistered = familyId ? await prisma.participant.count({ where: { eventId: e.id, active: true, child: { familyId } } }) : 0;
  return {
    rules,
    memberPriceCzk: e.memberPriceCzk,
    nonMemberPriceCzk: e.nonMemberPriceCzk,
    eventStart: e.startDate,
    alreadyRegistered,
    inFamily: !!familyId,
    oddil: await oddilField(e.id, rules),
    members: members.map((m) => ({
      id: m.id,
      isAdult: m.isAdult,
      // As if registered now with the profile's values (manual membership field / confirmed membership).
      isMember: isMember({ name: m.name, groupName: null, dateOfBirth: m.dateOfBirth, registrationStatus: "pending", customFieldValues: profileValues(m), registrationNumber: null, guardians: [], childId: m.id }, event),
      categories: rules ? allowedCategories(rules, m.isAdult).map((c) => ({ key: c.key, label: c.label, asksOddil: !!c.asksOddil })) : [],
    })),
  };
}

// answers / reviewed: the registration step (slice 5 #3) -- the event's required fields + the "Údaje jsou aktuální" tick.
export type RegistrationPick = { memberId: string; priceCategory?: unknown; oddil?: unknown; answers?: unknown; reviewed?: unknown };

/** A pick's category (null without rules) + the Oddíl value when its category asks for it (null = invalid pick). */
export async function pickExtras(eventId: string, priceRules: unknown, isAdult: boolean, pick: { priceCategory?: unknown; oddil?: unknown }, known: Record<string, string> = {}) {
  const rules = readPriceRules(priceRules);
  if (!rules) return { priceCategory: null, values: {} };
  if (derivesCategory(rules)) {
    // The category follows the Oddíl answer (2026-11-26): the step's answer or the profile's value, else the price
    // block's own Oddíl choice (then also saved as the answer).
    const own = known[rules.oddilFieldKey]?.trim();
    const given = typeof pick.oddil === "string" ? pick.oddil.trim() : "";
    if (!own && given) {
      const oddil = await oddilField(eventId, rules);
      if (oddil && !oddil.options.includes(given)) return null;
    }
    const cat = categoryFromAnswer(rules, own || given, isAdult);
    return cat ? { priceCategory: cat.key, values: !own && given ? { [rules.oddilFieldKey]: given } : {} } : null;
  }
  const cat = categoryFor(rules, typeof pick.priceCategory === "string" ? pick.priceCategory : null, isAdult);
  if (!cat) return null;
  const oddil = cat.asksOddil ? await oddilField(eventId, rules) : null;
  if (oddil && !(typeof pick.oddil === "string" && oddil.options.includes(pick.oddil))) return null;
  return { priceCategory: cat.key, values: oddil ? { [oddil.key]: pick.oddil as string } : {} };
}

type EventRow = Awaited<ReturnType<typeof prisma.event.findUniqueOrThrow>>;
type EventCard = Awaited<ReturnType<typeof loadEventCard>>;

/** Per event, once per request: its document types, fields, card layout, pricing and whether it can re-send. */
async function loadEventCard(e: EventRow) {
  const [docTypes, fields, sender, priced, vars, org] = await Promise.all([
    prisma.eventListItem.findMany({ where: { eventId: e.id, kind: "document", active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.eventParticipantField.findMany({ where: { eventId: e.id, active: true } }),
    eventSender(e),
    withMembers(e),
    prisma.eventVariable.findMany({ where: { organizationId: e.organizationId, OR: [{ eventId: null }, { eventId: e.id }] }, orderBy: { eventId: { sort: "asc", nulls: "first" } } }),
    prisma.organization.findUniqueOrThrow({ where: { id: e.organizationId }, select: { portalProfileSections: true } }),
  ]);
  // Event variables shown to parents (2026-11-30): one value for the whole event, on its card, in the structure's
  // section order (this event's row wins over the organization-wide one).
  const byKey = new Map(vars.map((v) => [v.key, v]));
  const order = readStructure(org.portalProfileSections).map((s) => s.key);
  const shownVars = [...byKey.values()]
    .filter((v) => v.portalVisible && v.value.trim())
    .sort((a, b) => (order.indexOf(a.profileSection ?? "basic") + 1 || 99) - (order.indexOf(b.profileSection ?? "basic") + 1 || 99))
    .map((v) => ({ label: v.label, value: v.value }));
  return {
    variables: shownVars,
    // Fixed attachments (the same PDF for everyone) aren't tracked documents.
    docTypes: docTypes.filter((d) => !(d.data as DocumentTypeData | null)?.staticAttachment),
    fields,
    layout: resolvePortalLayout(readParticipantLayout(e.participantLayout).portal, new Set(fields.map((f) => f.key))),
    priced,
    canResend: !!sender,
  };
}

export const RESEND_PER_DAY = 3;

/**
 * One registration as the portal card shows it (slice 3 F), in the event's
 * card layout (src/lib/participant-layout.ts, "portal"): event basics,
 * status, price category, per document type what was sent / received /
 * is missing (+ upload where allowed), re-send, payment, chosen fields.
 */
export async function registrationCard(
  p: Awaited<ReturnType<typeof prisma.participant.findFirstOrThrow<{ include: { event: true; guardians: true; documents: true } }>>>,
  // The person's age group (price category label); the participant's own page passes its age at the event.
  isAdult: boolean,
  cards: Map<string, Promise<EventCard>>,
  person: { requiredEmpty: boolean; pendingChange: boolean },
  fromProfile: ProfileDoc[]
) {
  const e = p.event;
  if (!cards.has(e.id)) cards.set(e.id, loadEventCard(e));
  const card = await cards.get(e.id)!;
  const forMerge = { ...p, customFieldValues: p.customFieldValues as Record<string, string> | null };
  const accepted = p.registrationStatus === "accepted";
  // "Dokument platby" (slice 4 #5): shown in the payment block, not as a document / upload.
  const paymentDocTypeId = card.docTypes.some((d) => d.id === e.paymentDocTypeId) ? e.paymentDocTypeId : null;
  // The registration's own documents plus the ones its person's profile covers and the filled-in details cover.
  const fromDetails = (await detailsDocuments([p.id])).get(p.id) ?? [];
  const docs = [...p.documents, ...fromProfile, ...fromDetails];
  const paid = paymentDocTypeId ? docState(docs, paymentDocTypeId).state === "received" : null;
  const paidDoc = paymentDocTypeId ? p.documents.find((d) => d.eventListItemId === paymentDocTypeId && countsAsReceived(d)) : undefined;

  let payment = null;
  if (accepted && (p.registrationNumber != null || paymentDocTypeId)) {
    // Bank details only once the acceptance assigned a variable symbol (mirrors the e-mail).
    const assigned = p.registrationNumber != null;
    const qr = assigned ? await resolvePaymentQrImage(forMerge, card.priced) : null;
    payment = {
      priceCzk: effectivePriceCzk(forMerge, card.priced),
      account: assigned && e.registrationBankAccountNumber && e.registrationBankCode ? `${e.registrationBankAccountNumber}/${e.registrationBankCode}` : null,
      variableSymbol: assigned ? buildVariableSymbol(forMerge, card.priced) : "",
      qrDataUrl: qr ? `data:image/png;base64,${qr.toString("base64")}` : null,
      // null = no payment document type set (no paid / waiting line, as before).
      paid,
      // Automatic bank check (docs/bank-payments-design.md): the card polls /bank-check while unpaid.
      bankCheck: !!paymentDocTypeId && e.bankCheckEnabled && !!e.bankAccountId,
      paidViaBank: paidDoc?.receivedVia === "bank" ? paidDoc.receivedAt : null,
    };
  }

  const rules = readPriceRules(e.priceRules);
  const values = card.layout.sections.some((s) => s.kind === "fields" && !s.hidden) ? fieldTextValues(forMerge, card.priced, card.fields) : {};
  const label = (key: string) => card.fields.find((f) => f.key === key)?.label ?? key;
  const resendUsed = accepted && card.canResend ? await prisma.portalRateHit.count({ where: { key: `resend:${p.id}`, createdAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) } } }) : 0;
  const file = (d: (typeof p.documents)[number] | undefined) => (d ? { id: d.gcsPath ? d.id : null, date: d.receivedAt } : null);

  return {
    participantId: p.id,
    event: { name: e.name, publicTitle: e.publicTitle, startDate: e.startDate, endDate: e.endDate, kind: e.kind, membershipYear: e.membershipYear, location: e.location, info: e.portalInfo, variables: card.variables },
    status: p.registrationStatus,
    state: registrationState({
      accepted,
      docTypeIds: card.docTypes.map((d) => d.id),
      paymentDocTypeId,
      docs,
      requiredEmpty: person.requiredEmpty,
      pendingProfileChange: person.pendingChange,
    }),
    note: p.portalNote,
    category: rules ? (categoryFor(rules, p.priceCategory, isAdult)?.label ?? null) : null,
    payment,
    // Per tracked document type: sent to you (generated) / received from you /
    // missing; an upload waits for review or was rejected (slice 4 #6) -- those
    // don't count as received. One the person's permanent document covers is
    // received "z profilu (<event>)" and not asked for (slice 6 #4).
    documents: card.docTypes.filter((dt) => dt.id !== paymentDocTypeId).map((dt) => {
      const data = dt.data as DocumentTypeData | null;
      const mine = p.documents.filter((d) => d.eventListItemId === dt.id);
      const state = docState(mine, dt.id);
      const profile = fromProfile.find((f) => f.eventListItemId === dt.id)?.doc;
      const byDetails = fromDetails.some((f) => f.eventListItemId === dt.id);
      return {
        typeId: dt.id,
        name: documentDisplayName({ ...dt, data }),
        sent: file(mine.find((d) => d.receivedVia === "generated")),
        // A profile document downloads from the person store (portal person-documents route).
        // An earlier event's tick without a file (isTickOnly): received, nothing to download.
        received: profile ? (isTickOnly(profile) ? { id: null, date: profile.createdAt } : { id: profile.id, date: profile.createdAt, person: true }) : (file(mine.find(countsAsReceived)) ?? (byDetails ? { id: null, date: p.createdAt } : null)),
        // "Splněno vyplněním podrobných údajů": done by the details form, nothing to upload.
        fromDetails: byDetails,
        fromProfile: profile ? { event: profile.sourceEvent?.name ?? null } : null,
        review: profile ? null : mine.some((d) => d.reviewStatus === "pending") ? ("pending" as const) : state.state === "rejected" ? ("rejected" as const) : null,
        reviewNote: state.note,
        // Documents are asked for once the registration is accepted.
        canUpload: accepted && !!data?.allowPortalUpload && !profile && !data?.fromDetails,
        // "Stáhnout" (2026-11-26): an accepted registration's document with a template, created when downloaded.
        canGenerate: accepted && !!data?.templateGoogleDocId && !data?.staticAttachment,
      };
    }),
    // Re-send the acceptance e-mail (needs the event's sending account).
    resend: accepted && card.canResend ? { left: Math.max(0, RESEND_PER_DAY - resendUsed) } : null,
    sections: card.layout.sections
      .filter((s) => !s.hidden)
      .map((s) => (s.kind === "fields" ? { kind: s.kind, title: s.title ?? null, top: !!s.top, items: (s.fields ?? []).map((k) => ({ label: label(k), value: values[k] ?? "" })) } : { kind: s.kind })),
  };
}

/**
 * One PENDING participant of `child` in the event, filled from the profile's
 * live values (pending changes don't count yet) for the keys the event has,
 * plus guardians, childId and the parent's note. The admin accepts exactly as
 * for any other participant (unless the event auto-accepts, slice 3 E).
 * Shared by the portal and the public registration form.
 */
export async function createRegistration(
  child: PortalChild,
  eventId: string,
  opts: { note?: string; priceCategory?: string | null; values?: Record<string, string> }
): Promise<{ id: string }> {
  const fields = await prisma.eventParticipantField.findMany({ where: { eventId, active: true, kind: "custom" }, select: { key: true } });
  const values = { ...profileValues(child), ...opts.values };
  const customFieldValues = Object.fromEntries(fields.filter((f) => values[f.key]).map((f) => [f.key, values[f.key]]));
  return prisma.participant.create({
    data: {
      eventId,
      childId: child.id,
      name: fullNameFrom(child.firstName, child.lastName) || child.name,
      firstName: child.firstName,
      lastName: child.lastName,
      dateOfBirth: child.dateOfBirth,
      customFieldValues,
      portalNote: opts.note?.trim().slice(0, 2000) || null,
      priceCategory: opts.priceCategory ?? null,
      guardians: {
        create: child.guardians.map((g) => ({
          name: g.name,
          email: g.email,
          relationship: g.relationship,
          phone: g.phone,
          receivesCommunications: g.receivesCommunications,
          extra: g.extra ?? undefined,
        })),
      },
    },
    select: { id: true },
  });
}

/**
 * Portal "Přihlásit": the picked members of the scope -> pending
 * participants. Only members the event is available to (open, eligible,
 * before the deadline, not registered yet); "not_available" = none of the
 * picks was. Each picked person must answer the event's required fields
 * (slice 5 #3, else "invalid" + the error codes "<memberId>.<key>"): the
 * answers go onto the participant, profile fields also to the profile by
 * their portal rule (edit applied + pushed, approval a pending change).
 */
export async function registerFromPortal(
  scope: PortalScope,
  eventId: string,
  picks: RegistrationPick[],
  note: string
): Promise<{ ids: string[] } | { error: "not_available" } | { error: "invalid"; fields: string[] }> {
  const open = (await availableEvents(scope.organizationId, scope.members.map((m) => m.id))).find((a) => a.event.id === eventId);
  if (!open) return { error: "not_available" };
  const [eventFields, rules, pending] = await Promise.all([
    requiredEventFields([eventId]),
    templateRules(scope.organizationId),
    prisma.childChange.findMany({ where: { childId: { in: open.memberIds }, status: "pending" } }),
  ]);
  const chosen = [];
  const errors: string[] = [];
  for (const m of scope.members) {
    const pick = picks.find((p) => p.memberId === m.id);
    if (!pick || !open.memberIds.includes(m.id)) continue;
    const shown = shownValues(m, pending);
    const answered = pick.answers && typeof pick.answers === "object" && !Array.isArray(pick.answers) ? (pick.answers as Record<string, unknown>) : {};
    const known = { ...shown, ...Object.fromEntries(Object.entries(answered).filter(([, v]) => typeof v === "string" && v.trim()) as [string, string][]) };
    const extras = await pickExtras(eventId, open.event.priceRules, m.isAdult, pick, known);
    if (!extras) return { error: "not_available" };
    const { asked } = registrationStep(eventFields, rules, m, shown, open.event.detailsAfterAcceptance);
    const checked = checkAnswers(asked, pick.answers, { prefill: shown, reviewed: pick.reviewed === true });
    if (!checked.ok) errors.push(...checked.errors.map((e) => `${m.id}.${e}`));
    else chosen.push({ child: m, extras, routed: routeAnswers(asked, checked.values, profileValues(m), shown) });
  }
  if (errors.length) return { error: "invalid", fields: errors };
  if (chosen.length === 0) return { error: "not_available" };
  const ids: string[] = [];
  // ponytail: availableEvents' duplicate check and these creates aren't atomic --
  // a double-click race could register twice; the admin sees and deletes the extra row.
  for (const { child, extras, routed } of chosen) {
    ids.push((await createRegistration(child, eventId, { note, priceCategory: extras.priceCategory, values: { ...extras.values, ...routed.participant } })).id);
    // Same as a profile edit in the portal (src/app/api/portal/[token]/profile/route.ts).
    if (Object.keys(routed.profile).length) await updateProfile(child.id, routed.profile);
    for (const c of routed.proposals) await proposeChange(child.id, c.key, c.oldValue, c.newValue);
  }
  return { ids };
}

export const ADD_MEMBER_PER_DAY = 10;

/**
 * Portal "Přidat člena rodiny" (slice 8 #1, family links only): one person
 * { firstName, lastName, birthDate, isAdult, values, email?, phone? } +
 * guardians, checked exactly like a person of the public form
 * (validateSubmission with the basic fields parents may edit). Creates the
 * person in the family -- no registration, no membership -- and puts the
 * family under "Ke kontrole" in Lidé. Nothing is sent.
 */
export async function addFamilyMember(scope: PortalScope, body: unknown): Promise<{ id: string } | { error: "invalid"; fields: string[] }> {
  const o = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const checked = validateSubmission({ persons: [o.person], guardians: o.guardians }, { fields: memberFormFields(await visibleTemplates(scope.organizationId)), rules: null, oddil: null, today: new Date() });
  if (!checked.ok) return { error: "invalid", fields: checked.errors };
  const p = checked.data.persons[0];
  // The new person belongs where the family does.
  const family = await prisma.family.findUniqueOrThrow({ where: { id: scope.id }, select: { organizationId: true } });
  const child = await prisma.child.create({
    data: {
      name: fullNameFrom(p.firstName, p.lastName),
      firstName: p.firstName,
      lastName: p.lastName,
      dateOfBirth: new Date(p.birthDate),
      isAdult: p.isAdult,
      familyId: scope.id,
      organizationId: family.organizationId,
      fieldValues: p.values,
      guardians: { create: p.guardians.map((g) => ({ ...g, receivesCommunications: true })) },
    },
    select: { id: true },
  });
  await prisma.family.update({ where: { id: scope.id }, data: { needsReview: true } });
  return child;
}

/** Public events open in the portal for this link's adults, with their sale state and the buyer prefill. */
async function portalTicketEvents(scope: PortalScope) {
  const adult = scope.members.find((m) => m.isAdult && !m.leftAt);
  if (!adult) return [];
  const events = await prisma.event.findMany({
    where: { organizationId: scope.organizationId, kind: "public_event", portalOpen: true, status: "active", OR: [{ registrationDeadline: null }, { registrationDeadline: { gte: startOfToday() } }] },
    orderBy: { startDate: "asc" },
  });
  return Promise.all(
    events.map(async (e) => {
      const { types, settings } = eventSaleSetup(e);
      const left = remaining(types, settings, await soldCounts(e.id));
      return {
        id: e.id,
        name: e.name,
        publicTitle: e.publicTitle,
        startDate: e.startDate,
        endDate: e.endDate,
        location: e.location,
        info: e.portalInfo,
        maxPerOrder: orderCap(settings.maxPerOrder, left.total),
        texts: settings.texts,
        showLeft: settings.showLeft,
        tables: await publicTableInfo(e.id, settings.tables),
        fields: await ticketFormFields(e.id),
        types: types.map((ty) => ({ key: ty.key, label: ty.label, priceCzk: ty.priceCzk, left: left.perType[ty.key] })),
        prefill: { buyerName: adult.name, email: adult.guardians[0]?.email ?? "", phone: adult.guardians[0]?.phone ?? "" },
      };
    })
  );
}

/**
 * "Doplňte údaje" (2026-10-23): the answers to a two-step event's remaining fields after acceptance --
 * checked like the registration step, then routed the same way (participant always, profile per rule).
 */
export async function saveRegistrationDetails(scope: PortalScope, participantId: unknown, answers: unknown): Promise<{ ok: true } | { error: "not_found" } | { error: "invalid"; fields: string[] }> {
  const p = typeof participantId === "string" ? await prisma.participant.findUnique({ where: { id: participantId }, include: { event: true } }) : null;
  const child = p ? scope.members.find((m) => m.id === p.childId) : undefined;
  if (!p || !child || !p.event.detailsAfterAcceptance || p.registrationStatus !== "accepted" || p.event.status !== "active") return { error: "not_found" };
  const [eventFields, rules, pending] = await Promise.all([requiredEventFields([p.eventId]), templateRules(scope.organizationId), prisma.childChange.findMany({ where: { childId: child.id, status: "pending" } })]);
  const later = askedLater(askedFields(eventFields, rules, child.isAdult), true);
  const shown = shownValues(child, pending);
  const checked = checkAnswers(later, answers, { prefill: shown, reviewed: true });
  if (!checked.ok) return { error: "invalid", fields: checked.errors };
  const routed = routeAnswers(later, checked.values, profileValues(child), shown);
  await prisma.participant.update({ where: { id: p.id }, data: { customFieldValues: { ...((p.customFieldValues as Record<string, string> | null) ?? {}), ...routed.participant } } });
  if (Object.keys(routed.profile).length) await updateProfile(child.id, routed.profile);
  for (const c of routed.proposals) await proposeChange(child.id, c.key, c.oldValue, c.newValue);
  return { ok: true };
}
