import { prisma } from "@/lib/prisma";
import { evaluateCalc, readCalcSpec } from "@/lib/field-calc";
import { extendVariables, loadResolverContext, orderGuardians, type GuardianIn } from "@/lib/field-resolver";
import { contactEmail, readContactRule } from "@/lib/contact-email";
import { applySentences, loadSentences, sentenceValues } from "@/lib/sentences";
import { czechAccountToIban, buildSpaydString } from "@/lib/qr-platba";
import QRCode from "qrcode";
import { FIXED_PARTICIPANT_FIELDS } from "@/lib/fixed-participant-fields";
import { choiceText, composeValue, readComposite, toBoolean } from "@/lib/participant-fields";
import { adultAt, withMembers } from "@/lib/children";
import { defaultHealthNotes, healthNotesText, notesFor, sanitizeHealthNotes } from "@/lib/health-notes";
import { categoryFor, readPriceRules, rulePrice } from "@/lib/price-rules";
import type { AskedField } from "@/lib/registration-fields";
import { newPortalToken, portalLinkLine } from "@/lib/portal-gate";
import { portalLinkFor, publicUrl } from "@/lib/public-host";
import { getActiveDocumentTypes, getReceivedItemIds } from "@/lib/mail-helper-context";
import { buildDocumentChecklistText } from "@/lib/mail-bulk-status-template";

export type ParticipantForMerge = {
  // Set for a real participant: {{document_checklist}} reads their received documents.
  id?: string;
  name: string;
  firstName?: string | null;
  lastName?: string | null;
  groupName: string | null;
  dateOfBirth: Date | null;
  registrationStatus: string;
  customFieldValues: Record<string, string> | null;
  registrationNumber: number | null;
  childId?: string | null;
  // Not linked to a person: child / adult as registered (Participant.isAdult).
  isAdult?: boolean | null;
  // The parent's note sent with the registration (fixed field "poznamka_k_prihlasce").
  portalNote?: string | null;
  // Price rules (slice 3 C): the chosen category and when the registration was made.
  priceCategory?: string | null;
  createdAt?: Date;
  guardians: { name: string | null; email: string; relationship: string | null; phone: string | null; receivesCommunications: boolean }[];
};

/** The asked fields per age group + adult people of the event (src/lib/children.ts detailsAsk). */
export type DetailsAsk = { adults: AskedField[]; children: AskedField[]; adultChildIds: Set<string> };

/** What price rules need beyond the participant row (src/lib/children.ts withMembers). */
export type PriceContext = {
  adultChildIds: Set<string>;
  // Child id -> people of its Family with an active registration in the event (itself included).
  householdSize: Map<string, number>;
};

// Camp-fee membership used to be read from a hardcoded custom-field key;
// now admin-configurable per event (Event.vsMembershipFieldKey, set from
// the variable-symbol config panel -- see buildVariableSymbol below), with
// this as the fallback for events that haven't set it explicitly yet.
const DEFAULT_MEMBERSHIP_FIELD_KEY = "clenstvi_zare";

export type EventForMerge = {
  id: string;
  name: string;
  // The QR payment's message for the recipient (2026-11-29, variables); null = the event's name.
  qrMessage?: string | null;
  startDate: Date;
  endDate?: Date;
  senderEmail?: string | null;
  memberPriceCzk: number | null;
  nonMemberPriceCzk: number | null;
  registrationBankAccountNumber: string | null;
  registrationBankCode: string | null;
  vsYear?: number | null;
  vsEventType: number | null;
  vsOrderInYear: number | null;
  vsMembershipFieldKey: string | null;
  vsMemberValues?: unknown;
  mailQuestionnaireUrl: string | null;
  qrSizeMm: number | null;
  registrationDeadline: Date | null;
  healthNotes?: unknown;
  // Children with an accepted membership for this event's year (src/lib/children.ts
  // withMembers) -- only set for registration-connected events.
  memberChildIds?: Set<string>;
  // Event.priceRules (src/lib/price-rules.ts); null/missing = member / non-member pricing.
  priceRules?: unknown;
  priceContext?: PriceContext;
  // What the event asks, for the "Podrobné údaje" status (withMembers).
  detailsAsk?: DetailsAsk;
  // {{portal_link}} only for events using the module (slice 4 #11).
  registrationConnected?: boolean;
  kind?: string;
};

function formatDate(d: Date | null): string {
  if (!d) return "";
  const dt = new Date(d);
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${dt.getUTCFullYear()}`;
}

// "Primary guardian" for every guardian-kind document/email field (zast_jmeno, vztah,
// zast_telefon, ...): the one flagged receivesCommunications, else the first at all --
// same rule as resolveContactEmail below, reused rather than adding a second
// "hlavní zástupce" flag that would just duplicate it (Part 11-I of the participants/
// settings prompt asks for a documented primary-guardian rule; this is that rule).
function firstGuardian(p: ParticipantForMerge) {
  return (
    p.guardians.find((g) => g.receivesCommunications) ?? p.guardians[0] ?? { name: "", email: "", relationship: "", phone: "" }
  );
}

/** First guardian flagged to receive communications, else the first guardian at all. */
export function resolveContactEmail(p: { guardians: { email: string; receivesCommunications: boolean }[] }): string {
  return p.guardians.find((g) => g.receivesCommunications)?.email ?? p.guardians[0]?.email ?? "";
}

// A checkbox field stores "true"; typed/imported values are often Ano/Yes/1.
export const DEFAULT_MEMBER_VALUES = ["true", "ano", "yes", "1"];
export const normalizeMemberValue = (v: string) => v.trim().toLowerCase();

/** The event's "member" values (Nastavení akce -> variabilní symbol), or the defaults. */
export function memberValues(e: { vsMemberValues?: unknown }): string[] {
  const v = e.vsMemberValues;
  const list = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map(normalizeMemberValue) : [];
  return list.length > 0 ? list : DEFAULT_MEMBER_VALUES;
}

/**
 * The membership field's key when the membership comes from the membership
 * event (connected events only), else null. Lists, the participant detail and
 * documents then show that field as "Ano" -- the stored manual value is never
 * overwritten.
 */
export function confirmedMembershipKey(p: { childId?: string | null }, e: { vsMembershipFieldKey: string | null; memberChildIds?: Set<string> }): string | null {
  return p.childId && e.memberChildIds?.has(p.childId) ? (e.vsMembershipFieldKey ?? DEFAULT_MEMBERSHIP_FIELD_KEY) : null;
}

/** The membership field as lists show it in a connected event: Ano / Ne / "" when unknown (the stored value stays); else null. */
export function membershipDisplay(p: ParticipantForMerge, e: EventForMerge): { key: string; value: string } | null {
  if (e.memberChildIds === undefined) return null;
  return { key: e.vsMembershipFieldKey ?? DEFAULT_MEMBERSHIP_FIELD_KEY, value: memberLabel(p, e) };
}

// Stored "true" (a field's Ano/Ne values are normalised on save/import) or a
// default Ano value is a member; vsMemberValues is the older per-event list.
// In a registration-connected event, an accepted membership for the year also
// counts -- on top of the manual field, never instead of it.
/**
 * P2 (audit2): membership as shown -- "Ano" when a member, "Ne" only when known not to be (the field says no, or
 * a connected event's person is linked and isn't among the members), else "" (unknown: lists show "—", never "Ne").
 * Prices and VS keep isMember (they need a yes / no).
 */
export function memberLabel(p: ParticipantForMerge, e: EventForMerge): "Ano" | "Ne" | "" {
  if (isMember(p, e)) return "Ano";
  const raw = p.customFieldValues?.[e.vsMembershipFieldKey ?? DEFAULT_MEMBERSHIP_FIELD_KEY] ?? "";
  if (toBoolean(raw) === "false") return "Ne";
  if (e.memberChildIds !== undefined && p.childId) return "Ne";
  return "";
}

export function isMember(p: ParticipantForMerge, e: EventForMerge): boolean {
  if (confirmedMembershipKey(p, e)) return true;
  const key = e.vsMembershipFieldKey ?? DEFAULT_MEMBERSHIP_FIELD_KEY;
  const raw = p.customFieldValues?.[key] ?? "";
  return toBoolean(raw) === "true" || memberValues(e).includes(normalizeMemberValue(raw));
}

/** Adult or child as the event sees the person: the person's own flag, else as registered, else by age. */
function adultOf(p: ParticipantForMerge, e: EventForMerge): boolean {
  if (p.childId) return !!(e.priceContext?.adultChildIds.has(p.childId) || e.detailsAsk?.adultChildIds.has(p.childId));
  return p.isAdult ?? adultAt(p.dateOfBirth, e.startDate);
}

/** "Podrobné údaje": the asked fields of this person all filled -> "vyplněno", else "chybí N"; "" = the event asks none. */
export function detailsStatus(p: ParticipantForMerge, e: EventForMerge): string {
  const ask = e.detailsAsk;
  if (!ask) return "";
  const asked = adultOf(p, e) ? ask.adults : ask.children;
  const missing = asked.filter((f) => !p.customFieldValues?.[f.key]?.trim()).length;
  return asked.length === 0 ? "" : missing ? `chybí ${missing}` : "vyplněno";
}

export function effectivePriceCzk(p: ParticipantForMerge, e: EventForMerge): number | null {
  const rules = readPriceRules(e.priceRules);
  if (!rules) return isMember(p, e) ? e.memberPriceCzk : e.nonMemberPriceCzk;
  return rulePrice(rules, {
    category: p.priceCategory,
    isAdult: p.childId ? !!e.priceContext?.adultChildIds.has(p.childId) : !!p.isAdult,
    isMember: isMember(p, e),
    createdAt: p.createdAt ?? new Date(),
    eventStart: e.startDate,
    householdCount: (p.childId && e.priceContext?.householdSize.get(p.childId)) || 1,
  });
}

/**
 * Composes the payment variable symbol by concatenating, no separators:
 * 2-digit year (from the event's start date) + 1-digit event type +
 * 1-digit order-in-year (both admin-set per event) + 1-digit membership
 * flag (0 non-member / 1 member) + the participant's own 4-digit sequence
 * number -- e.g. year 26, type 1, order 1, non-member, sequence 217 ->
 * "261100217".
 */
export function buildVariableSymbol(p: ParticipantForMerge, e: EventForMerge): string {
  if (p.registrationNumber == null) return "";
  const year = String((e.vsYear ?? e.startDate.getUTCFullYear()) % 100).padStart(2, "0");
  const type = String(e.vsEventType ?? 0).slice(-1);
  const order = String(e.vsOrderInYear ?? 0).slice(-1);
  const membership = isMember(p, e) ? "1" : "0";
  const sequence = String(p.registrationNumber).padStart(4, "0");
  return `${year}${type}${order}${membership}${sequence}`;
}

const BUILTIN_RESOLVERS: Record<string, (p: ParticipantForMerge) => string> = {
  name: (p) => p.name,
  firstName: (p) => p.firstName ?? "",
  lastName: (p) => p.lastName ?? "",
  groupName: (p) => p.groupName ?? "",
  dateOfBirth: (p) => formatDate(p.dateOfBirth),
  registrationStatus: (p) => p.registrationStatus,
  portalNote: (p) => p.portalNote ?? "",
};

const GUARDIAN_RESOLVERS: Record<string, (p: ParticipantForMerge) => string> = {
  name: (p) => firstGuardian(p).name ?? "",
  email: (p) => firstGuardian(p).email ?? "",
  relationship: (p) => firstGuardian(p).relationship ?? "",
  phone: (p) => firstGuardian(p).phone ?? "",
};

/**
 * QR image resolver is separate (async, needs a PNG render) -- resolved
 * inline in resolveVariables rather than through a sync map.
 */
export async function resolvePaymentQrImage(p: ParticipantForMerge, e: EventForMerge): Promise<Buffer | null> {
  const price = effectivePriceCzk(p, e);
  if (price == null || !e.registrationBankAccountNumber || !e.registrationBankCode) return null;
  const iban = czechAccountToIban(e.registrationBankAccountNumber, e.registrationBankCode);
  if (!iban) return null;
  const vs = buildVariableSymbol(p, e) || undefined;
  const spayd = buildSpaydString(iban, price, qrMessageFor(p, e, vs ?? ""), vs);
  return QRCode.toBuffer(spayd, { type: "png", margin: 1, width: 400 });
}

/**
 * The QR payment's message for the recipient: the event's own text with {{variables}} -- the participant's name
 * parts, the event name, the variable symbol and any field of theirs -- else the event's name. The bank format
 * limits it (60 characters, no diacritics; buildSpaydString cleans it).
 */
export function qrMessageFor(p: { name: string; firstName?: string | null; lastName?: string | null; customFieldValues?: Record<string, string> | null }, e: { name: string; qrMessage?: string | null }, vs: string): string {
  if (!e.qrMessage?.trim()) return e.name;
  const vars: Record<string, string> = {
    ...(p.customFieldValues ?? {}),
    participant_name: p.name,
    Name: p.name,
    participant_first_name: p.firstName ?? "",
    participant_last_name: p.lastName ?? "",
    camp_name: e.name,
    var_symb: vs,
    variable_symbol: vs,
  };
  return e.qrMessage.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k: string) => vars[k] ?? "").replace(/\s+/g, " ").trim() || e.name;
}

// Default side length of the payment QR in documents: big enough to scan
// from a printed page, small enough not to take over the form.
export const DEFAULT_QR_SIZE_MM = 35;

/**
 * {{portal_link}} / {{portal_link_line}} (slice 4 #11): the participant's
 * family link, else the person's own -- only for a linked participant of a
 * connected event or a membership year, else both empty. A missing token is
 * created only with `create` (a real send whose template uses it, or document
 * generation); otherwise (previews) the link shows as ".../p/…".
 */
export async function portalLinkVars(
  participant: { childId?: string | null },
  event: { registrationConnected?: boolean; kind?: string },
  create: boolean
): Promise<{ portal_link: string; portal_link_line: string }> {
  const none = { portal_link: "", portal_link_line: "" };
  if (!participant.childId || !(event.registrationConnected || event.kind === "membership")) return none;
  const child = await prisma.child.findUnique({ where: { id: participant.childId }, select: { id: true, organizationId: true, portalToken: true, family: { select: { id: true, portalToken: true } } } });
  if (!child) return none;
  let token = child.family ? child.family.portalToken : child.portalToken;
  if (!token && create) {
    token = newPortalToken();
    if (child.family) await prisma.family.update({ where: { id: child.family.id }, data: { portalToken: token } });
    else await prisma.child.update({ where: { id: child.id }, data: { portalToken: token } });
  }
  // The person's organization's portal (its web page embedding it, or the portal host).
  const link = await portalLinkFor(child.organizationId, token ?? "…");
  if (!link) return none;
  return { portal_link: link, portal_link_line: portalLinkLine(link) };
}

/** Whether a template text uses the portal link (a send then creates a missing token). */
export const usesPortalLink = (...texts: string[]) => texts.some((t) => t.includes("{{portal_link") || t.includes("{{details_link") || t.includes("{{membership_offer_link"));

/**
 * {{membership_offer_link}} (2026-10-27): for a participant not in Členové, the organization's membership
 * registration ("Ještě nejsem členem" event) pre-filled from this registration: /r/<slug>?nabidka=<token>
 * (the participant's own token; the form asks the birth date before pre-filling). "" otherwise.
 */
async function membershipOfferVars(participant: { id?: string; childId?: string | null }, event: { id: string }, create: boolean) {
  const none = { membership_offer_link: "" };
  if (!participant.id || participant.childId) return none;
  const org = await prisma.organization.findFirst({ where: { events: { some: { id: event.id } } }, select: { id: true, portalJoinEventId: true } });
  const join = org?.portalJoinEventId
    ? await prisma.event.findFirst({ where: { id: org.portalJoinEventId, organizationId: org.id, publicRegistration: true, publicSlug: { not: null }, AND: [{ OR: [{ kind: "public_event" }, { modules: { some: { moduleKey: "registration", enabled: true } } }] }] }, select: { id: true, publicSlug: true } })
    : null;
  if (!org || !join) return none;
  const { participantToken } = await import("@/lib/participant-link");
  const t = await participantToken(participant.id, create);
  if (!t?.token) return { membership_offer_link: create ? "" : `https://…/r/${join.publicSlug}?nabidka=…` };
  return { membership_offer_link: (await publicUrl("registration", join.id, `/r/${join.publicSlug}?nabidka=${t.token}`, org.id)) ?? "" };
}

/**
 * The portal link + {{details_link}} (2026-10-23): where to fill in the rest of the details, upload the
 * documents and pay -- the family portal when the participant is linked to a person, else the
 * participant's own page (src/lib/participant-link.ts). {{details_link_line}}: a whole sentence or "".
 */
async function detailsLinkVars(participant: { id?: string; childId?: string | null }, event: { registrationConnected?: boolean; kind?: string }, create: boolean) {
  const portal = await portalLinkVars(participant, event, create);
  const { participantLinkUrl } = await import("@/lib/participant-link");
  const link = portal.portal_link || (participant.id ? await participantLinkUrl(participant.id, create) : "");
  // The sentence says which of the two it is: a member's family portal, or the page for this registration only.
  const line = !link
    ? ""
    : portal.portal_link
      ? `Údaje, dokumenty a platbu najdete v rodinném portálu: ${link} (při prvním otevření se zeptá na datum narození).`
      : `Údaje, dokumenty a platbu k této přihlášce najdete na její osobní stránce: ${link} (při otevření se zeptá na datum narození přihlášeného).`;
  return { ...portal, details_link: link, details_link_line: line };
}

export function formatDateRange(startDate: Date, endDate: Date): string {
  const start = startDate.toLocaleDateString("cs-CZ");
  const end = endDate.toLocaleDateString("cs-CZ");
  return start === end ? start : `${start} – ${end}`;
}

export async function resolveVariables(
  participant: ParticipantForMerge,
  event: EventForMerge,
  // Which fields are filled: generated documents ("documents") or e-mails ("email").
  surface: "documents" | "email" = "documents",
  // Create a missing portal link for {{portal_link}} (see portalLinkVars).
  createPortalLink = false
): Promise<{ text: Record<string, string>; images: Record<string, Buffer>; imageSizesMm: Record<string, number> }> {
  // All active fields: a composite field may be built from fields that aren't
  // themselves on this surface.
  const allFields = await prisma.eventParticipantField.findMany({ where: { eventId: event.id, active: true } });
  // Event-level fields -- not participant-scoped, so not an
  // EventParticipantField row, always resolved regardless of surfaces.
  // Same keys as the fixed per-purpose email variables in
  // src/lib/email-template-preview.ts, so {{camp_name}}/{{questionnaire_url}}
  // resolve the same way in both document merge and email templates.
  const text: Record<string, string> = {
    // Every participant e-mail and document offers the same values (2026-10-22).
    participant_name: participant.name,
    camp_name: event.name,
    date_range: event.endDate ? formatDateRange(event.startDate, event.endDate) : "",
    // The event's tracked documents, received or still missing (as in the status e-mail).
    sender_email: event.senderEmail ?? "",
    document_checklist: participant.id ? buildDocumentChecklistText(await getActiveDocumentTypes(event.id), await getReceivedItemIds(participant.id)) : "",
    questionnaire_url: event.mailQuestionnaireUrl ?? "",
    // Same "whole clause, vanishes cleanly when unset" trick as registration_deadline
    // below -- Part 8: "questionnaire URL line is omitted when the event has none",
    // which a bare {{questionnaire_url}} can't do inside fixed surrounding text.
    questionnaire_line: event.mailQuestionnaireUrl
      ? `Odkaz na vyplnění dotazníku: ${event.mailQuestionnaireUrl}.`
      : "",
    // The bare date -- the template writes its own sentence around it.
    registration_deadline: event.registrationDeadline ? formatDate(event.registrationDeadline) : "",
    // The whole sentence, empty when the event has no deadline (no conditional
    // blocks in templates, so this is how a line can vanish cleanly).
    registration_deadline_line: event.registrationDeadline
      ? `Vyplněné a podepsané dokumenty nám prosím pošlete zpět nejpozději do ${formatDate(event.registrationDeadline)}.`
      : "",
    ...(await detailsLinkVars(participant, event, createPortalLink)),
    ...(await membershipOfferVars(participant, event, createPortalLink)),
    // {{organization_name}} (organizations step 5): the event's organization, never a hard-coded name.
    organization_name: (await prisma.organization.findFirst({ where: { events: { some: { id: event.id } } }, select: { name: true } }))?.name ?? "",
  };
  const images: Record<string, Buffer> = {};
  const imageSizesMm: Record<string, number> = {};

  if ((participant.childId && event.memberChildIds === undefined) || (event.priceRules && !event.priceContext)) event = await withMembers(event);
  const values = fieldTextValues(participant, event, allFields);
  // {{health_notes}}: the Zdravotní poznámky (Nastavení akce -> Zdraví), all of them, in order.
  const healthConfig = event.healthNotes == null ? defaultHealthNotes(allFields) : sanitizeHealthNotes(event.healthNotes, new Set(allFields.map((f) => f.key)));
  text.health_notes = healthNotesText(notesFor(healthConfig, "all", values, Object.fromEntries(allFields.map((f) => [f.key, f.label]))));
  for (const f of allFields) {
    if (!f.surfaces.includes(surface)) continue;
    if (f.kind === "computed" && f.computedType === "payment_qr_image") {
      const image = await resolvePaymentQrImage(participant, event);
      if (image) {
        images[f.key] = image;
        imageSizesMm[f.key] = event.qrSizeMm ?? DEFAULT_QR_SIZE_MM;
      }
    } else if (values[f.key] !== undefined) {
      text[f.key] = values[f.key];
    }
  }

  // Fields Manager (phase 1): with the organization flag on, aliases, guardian slot keys and the linked / free
  // event variables are added -- only keys that don't exist today, so existing templates print the same.
  const resolver = await loadResolverContext(event.id);
  if (resolver.flagOn) {
    // Redesign R10 (Q-R4): the organization's own wording of the sentence variables, when it set one.
    Object.assign(text, applySentences(text, await loadSentences(event.id), sentenceValues(text, event)));
    // {{is_adult}} (2026-11-24): Ano / Ne -- 18+ at the event's start, or as set by hand on the person's profile.
    if (!("is_adult" in text)) text.is_adult = adultOf(participant, event) ? "Ano" : "Ne";
    const ownFieldKeys = new Set((await prisma.eventParticipantField.findMany({ where: { eventId: event.id }, select: { key: true } })).map((f) => f.key));
    return { text: extendVariables(text, resolver, participant.guardians as GuardianIn[], ownFieldKeys), images, imageSizesMm };
  }
  return { text, images, imageSizesMm };
}

/**
 * Assigns a stable, per-event sequential registration number the first
 * time a participant is accepted (used as the payment variable symbol) --
 * a no-op if one is already set. Transactional to avoid two concurrent
 * accepts racing to the same number.
 */
export async function ensureRegistrationNumber(participantId: string, eventId: string): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.participant.findUnique({
      where: { id: participantId },
      select: { registrationNumber: true },
    });
    if (existing?.registrationNumber != null) return existing.registrationNumber;

    const max = await tx.participant.aggregate({
      where: { eventId },
      _max: { registrationNumber: true },
    });
    const next = (max._max.registrationNumber ?? 0) + 1;
    await tx.participant.update({ where: { id: participantId }, data: { registrationNumber: next } });
    return next;
  });
}

type FieldForValues = { key: string; kind: string; fieldType: string; computedType: string | null; options: unknown };

/**
 * Text value of every given field for one participant (no QR image, no DB):
 * builtin/guardian/custom/computed text, then composite fields built from those.
 * Shared by merge/e-mail variables and the roster/Documents columns.
 */
export function fieldTextValues(participant: ParticipantForMerge, event: EventForMerge, fields: FieldForValues[]): Record<string, string> {
  const values: Record<string, string> = {};
  const confirmedKey = confirmedMembershipKey(participant, event);
  for (const f of fields) {
    const fixedDef = FIXED_PARTICIPANT_FIELDS.find((d) => d.key === f.key);
    if (f.kind === "custom" && f.key === confirmedKey) {
      values[f.key] = "Ano";
    } else if (f.kind === "custom" && event.memberChildIds !== undefined && f.key === (event.vsMembershipFieldKey ?? DEFAULT_MEMBERSHIP_FIELD_KEY)) {
      // A connected event knows who's a member: the membership field reads Ano / Ne, never empty.
      values[f.key] = memberLabel(participant, event);
    } else if (f.kind === "builtin") {
      // Dospělý / dítě needs the event (a linked person's age at its start).
      if (fixedDef?.builtinProp === "isAdult") values[f.key] = adultOf(participant, event) ? "dospělý" : "dítě";
      const fn = fixedDef?.builtinProp ? BUILTIN_RESOLVERS[fixedDef.builtinProp] : undefined;
      if (fn) values[f.key] = fn(participant);
    } else if (f.kind === "guardian") {
      const fn = fixedDef?.guardianProp ? GUARDIAN_RESOLVERS[fixedDef.guardianProp] : undefined;
      if (fn) values[f.key] = fn(participant);
    } else if (f.kind === "custom" && f.fieldType !== "composite") {
      // Stored as plain strings; "true"/"false" of boolean fields read Ano/Ne.
      const raw = participant.customFieldValues?.[f.key];
      const b = f.fieldType === "boolean" || f.fieldType === "consent" ? toBoolean(raw, f.options) : null;
      // Ano / Ne, or "ANO / NE" with the one not chosen struck through (the field's document format).
      values[f.key] = b !== null ? choiceText(b, f.options) : f.fieldType === "multi" && raw ? raw.split("\n").filter(Boolean).join(", ") : raw ?? "";
    } else if (f.kind === "computed") {
      if (f.computedType === "effective_price") {
        const price = effectivePriceCzk(participant, event);
        values[f.key] = price != null ? `${price} Kč` : "";
      } else if (f.computedType === "variable_symbol") {
        values[f.key] = buildVariableSymbol(participant, event);
      } else if (f.computedType === "contact_email") {
        // Redesign R9: the event's own rule when the admin set one in the Fields Manager, else today's value.
        const rule = (f.options as { contactRule?: unknown } | null)?.contactRule;
        values[f.key] = rule
          ? contactEmail(readContactRule(rule), participant, adultOf(participant, event), fields.filter((x) => x.fieldType === "email").map((x) => x.key))
          : resolveContactEmail(participant);
      } else if (f.computedType === "membership_status") {
        values[f.key] = memberLabel(participant, event);
      } else if (f.computedType === "price_category") {
        const rules = readPriceRules(event.priceRules);
        values[f.key] = rules ? (categoryFor(rules, participant.priceCategory, adultOf(participant, event))?.label ?? "") : "";
      } else if (f.computedType === "details_status") {
        values[f.key] = detailsStatus(participant, event);
      }
    }
  }
  for (const f of fields) {
    // {{participant_name}} works in a composite's text too (as in the e-mails).
    if (f.fieldType === "composite") values[f.key] = composeValue(readComposite(f.options), (k) => values[k] ?? (k === "participant_name" ? participant.name : undefined));
    // Fields Manager calculated fields (phase 1; created from phase 3 on): same inputs as a composite.
    else if (f.fieldType === "calculated") {
      const spec = readCalcSpec(f.fieldType, f.options);
      // The person (adult or not, guardians in their order) for the contact calculation; is_adult = Ano / Ne.
      const adult = adultOf(participant, event);
      values[f.key] = spec
        ? evaluateCalc(spec, {
            valueOf: (k) => values[k] ?? (k === "participant_name" ? participant.name : k === "is_adult" ? (adult ? "Ano" : "Ne") : undefined),
            eventStart: event.startDate,
            person: { isAdult: adult, guardians: orderGuardians(participant.guardians as (GuardianIn & { position?: number | null })[]), emailKeys: fields.filter((x) => x.fieldType === "email").map((x) => x.key) },
          })
        : "";
    }
  }
  return values;
}
