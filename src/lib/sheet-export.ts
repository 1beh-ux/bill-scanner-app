// Sheet exports (2026-11-27): a Google Sheet kept up to date from the app -- participants or bills, the chosen
// columns in their order (all when none chosen), rewritten in place. One-way: the app never reads it back.
// The sheet: a pasted link, else a new one in the event's export folder (participants list / bills export folder).
// Runs: on demand, on a schedule (every N hours / daily at HH:MM Prague time, dueExports) and when participants reach
// one of its conditions (src/lib/automation.ts).
import { prisma } from "@/lib/prisma";
import { withMembers } from "@/lib/children";
import { fieldTextValues } from "@/lib/document-variables";
import { compareParticipantsBySurname } from "@/lib/participant-name";
import { createManifestSheet, sheetText, writeManifestValues } from "@/lib/drive";
import { exportFolder } from "@/lib/drive-folders";
import { documentDisplayName, type DocumentTypeData } from "@/lib/mail-reply-template";
import { docState } from "@/lib/registration-status";
import { profileDocuments } from "@/lib/person-documents";
import { detailsDocuments } from "@/lib/details-documents";
import { currentConditions } from "@/lib/automation";
import { requiredEventFields, templateRules } from "@/lib/portal-server";
import { askedFields } from "@/lib/registration-fields";
import { calcSource, isCalculatedField } from "@/lib/calculated-display";
import { readProfileSections } from "@/lib/portal-rules";
import { guardianSlotValues } from "@/lib/field-resolver";
import { guardianSlots as clampSlots } from "@/lib/org-features";
import { inputOptions, readGuardianSettings } from "@/lib/guardian-fields";
import { readPriceRules } from "@/lib/price-rules";
import { itemsLine, scanTime, tablesLine, ticketTypes, type OrderItem } from "@/lib/tickets";
import { ticketFieldVars } from "@/lib/ticket-fields";
import { ticketFormFields } from "@/lib/ticket-fields-server";

export type ExportKind = "participants" | "bills" | "orders";
// Orders (2026-12-18, public events' ticket orders): what makes a condition export run (src/lib/tickets-server.ts).
export const ORDER_CONDITIONS = ["order_new", "order_paid", "order_cancelled"] as const;
export type OrderCondition = (typeof ORDER_CONDITIONS)[number];
// used: worth exporting in this event (2026-11-27) -- a new export starts with these ticked.
// group (2026-11-29): the picker's section, as elsewhere -- basic / detailed / the organization's profile
// sections / event / guardians / calculated / registration & documents; calc: "calculated from" for the hover.
export type ExportColumn = { key: string; label: string; used?: boolean; group?: string; calc?: CalcInfoOut };
type CalcInfoOut = { kind: string; from: string; how: Record<string, string> };
export type ExportGroup = { id: string; label: string };

const DOC_TEXT = { received: "přijato", pending: "ke kontrole", rejected: "zamítnuto", none: "chybí" } as const;
const BILL_COLUMNS: ExportColumn[] = [
  { key: "billDate", label: "Datum" },
  { key: "merchantName", label: "Obchodník" },
  { key: "totalAmount", label: "Částka" },
  { key: "currency", label: "Měna" },
  { key: "amountCzk", label: "Částka v Kč" },
  { key: "categories", label: "Kategorie" },
  { key: "payer", label: "Platil" },
  { key: "paymentChannel", label: "Způsob platby" },
  { key: "paid", label: "Proplaceno" },
  { key: "status", label: "Stav" },
  { key: "notes", label: "Poznámka" },
  { key: "file", label: "Soubor" },
];
// One row per order; "t:<price key>" = tickets of that type, "f:<key>" = the event's own ticket-form fields.
const ORDER_COLUMNS: ExportColumn[] = [
  { key: "number", label: "Číslo" },
  { key: "createdAt", label: "Vytvořeno" },
  { key: "buyerName", label: "Jméno" },
  { key: "email", label: "E-mail" },
  { key: "phone", label: "Telefon" },
  { key: "items", label: "Vstupenky" },
  { key: "count", label: "Počet" },
  { key: "table", label: "Stůl" },
  { key: "totalCzk", label: "Celkem Kč" },
  { key: "vs", label: "VS" },
  { key: "status", label: "Stav" },
  { key: "paidAt", label: "Zaplaceno" },
  { key: "paidVia", label: "Způsob úhrady" },
  { key: "sentAt", label: "Vstupenky odeslány" },
  { key: "reminderAt", label: "Připomenuto" },
  { key: "used", label: "U vchodu" },
  { key: "usedTimes", label: "Čas vstupu" },
  { key: "note", label: "Poznámka" },
  { key: "source", label: "Odkud" },
  { key: "cancelledAt", label: "Zrušeno" },
  { key: "sendError", label: "Chyba odeslání" },
].map((c) => ({ ...c, used: !["source", "cancelledAt", "sendError", "usedTimes", "reminderAt", "table"].includes(c.key), group: "orders" }));
const ORDER_STATUS = { pending: "čeká na platbu", paid: "zaplaceno", cancelled: "zrušeno" } as const;
const ORDER_VIA: Record<string, string> = { bank: "banka", manual: "ručně" };
const ORDER_SOURCE: Record<string, string> = { public: "web", portal: "portál" };

async function orderColumns(eventId: string): Promise<ExportColumn[]> {
  const [event, fields] = await Promise.all([prisma.event.findUniqueOrThrow({ where: { id: eventId }, select: { priceRules: true } }), ticketFormFields(eventId)]);
  return [
    ...ORDER_COLUMNS,
    ...ticketTypes(readPriceRules(event.priceRules)).map((t) => ({ key: `t:${t.key}`, label: `Počet – ${t.label}`, used: true, group: "ticketTypes" })),
    ...fields.map((f) => ({ key: `f:${f.key}`, label: f.label, used: true, group: "event" })),
  ];
}

const BILL_STATUS: Record<string, string> = { approved: "schváleno", auto_approved: "schváleno automaticky", to_review: "ke kontrole", failed: "chyba", new: "nový", queued: "ve frontě", processing: "zpracovává se" };

/** The columns an export of this kind can have, in their default order. */
export async function availableColumns(eventId: string, kind: ExportKind): Promise<ExportColumn[]> {
  if (kind === "bills") return BILL_COLUMNS.map((c) => ({ ...c, used: true }));
  if (kind === "orders") return orderColumns(eventId);
  const [fields, docs, participants, event, eventFields, rules] = await Promise.all([
    prisma.eventParticipantField.findMany({ where: { eventId, active: true, NOT: { fieldType: "image" } }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }], select: { key: true, label: true, kind: true, computedType: true, fieldType: true, options: true } }),
    prisma.eventListItem.findMany({ where: { eventId, kind: "document", active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.participant.findMany({ where: { eventId }, select: { customFieldValues: true, _count: { select: { guardians: true } } } }),
    prisma.event.findUniqueOrThrow({ where: { id: eventId }, select: { organizationId: true, memberPriceCzk: true, nonMemberPriceCzk: true, priceRules: true, organization: { select: { guardianSlots: true, guardianProps: true } } } }),
    requiredEventFields([eventId]),
    prisma.event.findUniqueOrThrow({ where: { id: eventId }, select: { organizationId: true } }).then((e) => templateRules(e.organizationId)),
  ]);
  // Used in this event: asked on its form, filled in for somebody, or one of the always-useful built-in ones.
  const asked = new Set(askedFields(eventFields, rules).map((f) => f.key));
  const filled = new Set(participants.flatMap((p) => Object.entries((p.customFieldValues as Record<string, unknown> | null) ?? {}).filter(([, v]) => typeof v === "string" && v.trim()).map(([k]) => k)));
  const hasGuardians = participants.some((p) => p._count.guardians > 0);
  const priced = event.memberPriceCzk != null || event.nonMemberPriceCzk != null || !!event.priceRules;
  const used = (f: (typeof fields)[number]) =>
    f.kind === "builtin"
      ? ["Name", "participant_first_name", "participant_last_name", "datum_narozeni"].includes(f.key)
      : f.kind === "guardian"
        ? hasGuardians && f.key !== "zak_zast_jmeno"
        : f.kind === "computed"
          ? f.computedType === "contact_email" || (priced && (f.computedType === "effective_price" || f.computedType === "variable_symbol"))
          : asked.has(f.key) || filled.has(f.key);
  const [templates, orgRow] = await Promise.all([
    prisma.participantFieldTemplate.findMany({ where: { organizationId: event.organizationId }, select: { key: true, level: true, profileSection: true, section: true } }),
    prisma.organization.findUniqueOrThrow({ where: { id: event.organizationId }, select: { portalProfileSections: true } }),
  ]);
  const sections = readProfileSections(orgRow.portalProfileSections);
  const tpl = new Map(templates.map((t) => [t.key, t]));
  const sectionLabel = new Map(sections.map((s) => [s.key, s.label]));
  const groupOf = (f: (typeof fields)[number]): string => {
    if (f.kind === "computed" || f.fieldType === "calculated" || f.fieldType === "composite") return "calculated";
    if (f.kind === "guardian") return "guardians";
    if (f.kind === "builtin") return "basic";
    const t = tpl.get(f.key);
    if (!t) return "event";
    if (t.section) return `s:${t.section}`;
    if (t.profileSection && sectionLabel.has(t.profileSection)) return `s:${sectionLabel.get(t.profileSection)}`;
    return t.level === "detailed" ? "detailed" : "basic";
  };
  // The calculated mark's hover (calculated-display.ts): what from and how.
  const calcFrom = (f: (typeof fields)[number]) => (isCalculatedField(f) ? calcSource(f, fields) : undefined);
  return [
    { key: "status", label: "Přihláška", used: true, group: "registration" },
    { key: "complete", label: "Kompletní", used: true, group: "registration" },
    { key: "registeredAt", label: "Přihlášen(a)", used: true, group: "registration" },
    ...fields.map((f) => ({ key: `f:${f.key}`, label: f.label, used: used(f), group: groupOf(f), calc: calcFrom(f) })),
    // Every guardian (2026-11-29): Zástupce 1, 2, … -- name, e-mail, phone, relationship and the organization's own
    // guardian fields; ticked for every slot once the event has guardians at all.
    ...guardianColumns(event.organization, Math.max(0, ...participants.map((p) => p._count.guardians))),
    ...docs.filter((d) => !(d.data as DocumentTypeData | null)?.staticAttachment).map((d) => ({ key: `doc:${d.id}`, label: documentDisplayName({ ...d, data: d.data as DocumentTypeData | null }), used: true, group: "documents" })),
  ];
}

/** The picker's sections in their order (the ones with columns only); "s:<name>" = an own profile section. */
export function exportGroups(cols: ExportColumn[]): ExportGroup[] {
  const fixed: ExportGroup[] = [
    { id: "orders", label: "Objednávka" },
    { id: "ticketTypes", label: "Vstupenky podle druhu" },
    { id: "registration", label: "Přihláška" },
    { id: "basic", label: "Základní" },
    { id: "detailed", label: "Podrobné" },
  ];
  const own = [...new Set(cols.map((c) => c.group).filter((g): g is string => !!g && g.startsWith("s:")))].map((id) => ({ id, label: id.slice(2) }));
  const rest: ExportGroup[] = [
    { id: "event", label: "Pole akce" },
    { id: "guardians", label: "Zástupci" },
    { id: "calculated", label: "Vypočtená" },
    { id: "documents", label: "Dokumenty" },
    { id: "bills", label: "Účtenky" },
  ];
  const has = new Set(cols.map((c) => c.group ?? "bills"));
  return [...fixed, ...own, ...rest].filter((g) => has.has(g.id));
}

/** The sheet's header row: the export's own names (headers), else the column's. */
export const headerOf = (c: ExportColumn, headers: unknown) => {
  const h = headers && typeof headers === "object" ? (headers as Record<string, unknown>)[c.key] : undefined;
  return typeof h === "string" && h.trim() ? h.trim() : c.label;
};

const GUARDIAN_PROP_LABELS: Record<string, string> = { name: "jméno", email: "e-mail", phone: "telefon", relation: "vztah" };
function guardianColumns(org: { guardianSlots: number; guardianProps: unknown }, most: number): ExportColumn[] {
  const own = readGuardianSettings(org.guardianProps).fields;
  return Array.from({ length: clampSlots(org.guardianSlots) }, (_, i) => i + 1).flatMap((n) => [
    // Every slot the organization allows, so a second guardian filled in later is already in the sheet.
    ...Object.entries(GUARDIAN_PROP_LABELS).map(([prop, l]) => ({ key: `g:guardian${n}_${prop}`, label: `Zástupce ${n} – ${l}`, used: most > 0, group: "guardians" })),
    ...own.map((f) => ({ key: `g:guardian${n}_${f.key}`, label: `Zástupce ${n} – ${f.label}`, used: most > 0, group: "guardians" })),
  ]);
}

const pick = (all: ExportColumn[], chosen: string[]) => (chosen.length ? chosen.map((k) => all.find((c) => c.key === k)).filter((c): c is ExportColumn => !!c) : all);
const date = (d: Date | null) => (d ? d.toLocaleDateString("cs-CZ", { timeZone: "Europe/Prague" }) : "");

async function participantRows(eventId: string, chosen: string[], headers: unknown): Promise<string[][]> {
  const event = await withMembers(await prisma.event.findUniqueOrThrow({ where: { id: eventId } }));
  const [cols, fields, participants, conditions] = await Promise.all([
    availableColumns(eventId, "participants").then((all) => pick(all, chosen)),
    prisma.eventParticipantField.findMany({ where: { eventId, active: true } }),
    prisma.participant.findMany({ where: { eventId, active: true }, include: { guardians: true, documents: true } }),
    currentConditions(eventId),
  ]);
  const [fromProfile, fromDetails] = await Promise.all([profileDocuments(participants), detailsDocuments(participants.map((p) => p.id))]);
  participants.sort(compareParticipantsBySurname);
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: event.organizationId }, select: { guardianSlots: true, guardianProps: true } });
  const ownGuardian = readGuardianSettings(org.guardianProps).fields;
  return [
    cols.map((c) => headerOf(c, headers)),
    ...participants.map((p) => {
      const values = fieldTextValues({ ...p, customFieldValues: p.customFieldValues as Record<string, string> | null }, event, fields);
      const docs = [...p.documents, ...(fromProfile.get(p.id) ?? []), ...(fromDetails.get(p.id) ?? [])];
      const g = guardianSlotValues(p.guardians, clampSlots(org.guardianSlots), ownGuardian.map((f) => f.key), Object.fromEntries(ownGuardian.map((f) => [f.key, inputOptions(f)])));
      return cols.map((c) => {
        if (c.key.startsWith("g:")) return sheetText(g[c.key.slice(2)] ?? "");
        if (c.key === "status") return p.registrationStatus === "accepted" ? "přijatá" : "čeká";
        if (c.key === "complete") return conditions.get(p.id)?.has("complete") ? "ano" : "ne";
        if (c.key === "registeredAt") return date(p.createdAt);
        if (c.key.startsWith("f:")) return sheetText(values[c.key.slice(2)] ?? "");
        if (c.key.startsWith("doc:")) return DOC_TEXT[docState(docs, c.key.slice(4)).state];
        return "";
      });
    }),
  ];
}

export async function orderRowsFor(eventId: string, chosen: string[], headers: unknown): Promise<(string | number)[][]> {
  const [cols, fields, orders] = await Promise.all([
    orderColumns(eventId).then((all) => pick(all, chosen)),
    ticketFormFields(eventId),
    prisma.ticketOrder.findMany({ where: { eventId }, orderBy: { number: "asc" }, include: { tickets: { select: { seq: true, priceKey: true, usedAt: true, tableNo: true }, orderBy: { seq: "asc" } } } }),
  ]);
  const when = (d: Date | null) => (d ? scanTime(d) : "");
  return [
    cols.map((c) => headerOf(c, headers)),
    ...orders.map((o) => {
      const answers = ticketFieldVars(fields, o.fieldValues as Record<string, unknown> | null);
      const used = o.tickets.filter((t) => t.usedAt);
      return cols.map((c): string | number => {
        if (c.key.startsWith("t:")) return o.tickets.filter((t) => t.priceKey === c.key.slice(2)).length;
        if (c.key.startsWith("f:")) return sheetText(answers[c.key.slice(2)] ?? "");
        switch (c.key) {
          case "number": return o.number;
          case "createdAt": return when(o.createdAt);
          case "buyerName": return sheetText(o.buyerName);
          case "email": return sheetText(o.email);
          case "phone": return sheetText(o.phone ?? "");
          case "items": return sheetText(itemsLine(o.items as OrderItem[]));
          case "count": return o.tickets.length;
          case "table": return tablesLine(o.tickets.map((t) => t.tableNo));
          case "totalCzk": return o.totalCzk;
          case "vs": return o.variableSymbol;
          case "status": return ORDER_STATUS[o.status];
          case "paidAt": return when(o.paidAt);
          case "paidVia": return o.paidVia ? (ORDER_VIA[o.paidVia] ?? o.paidVia) : "";
          case "sentAt": return when(o.ticketsSentAt);
          case "reminderAt": return when(o.reminderSentAt);
          case "used": return used.length;
          case "usedTimes": return used.map((t) => `${t.seq}: ${scanTime(t.usedAt!)}`).join(", ");
          case "note": return sheetText(o.note ?? "");
          case "source": return ORDER_SOURCE[o.source] ?? o.source;
          case "cancelledAt": return when(o.cancelledAt);
          case "sendError": return sheetText(o.sendError ?? "");
          default: return "";
        }
      });
    }),
  ];
}

/** An order changed (new / paid / cancelled): the event's order exports waiting for that run now. Never throws. */
export async function runOrderExports(eventId: string, condition: OrderCondition): Promise<void> {
  try {
    const exports = await prisma.sheetExport.findMany({ where: { eventId, kind: "orders", active: true, conditions: { has: condition } }, select: { id: true } });
    for (const x of exports) await runSheetExport(x.id);
  } catch (err) {
    console.log(`[sheet-export] orders ${eventId}:`, String(err).slice(0, 300));
  }
}

async function billRows(eventId: string, chosen: string[], headers: unknown): Promise<(string | number)[][]> {
  const cols = pick(BILL_COLUMNS, chosen);
  const bills = await prisma.bill.findMany({
    where: { eventId },
    orderBy: [{ billDate: "asc" }, { createdAt: "asc" }],
    include: { categories: { include: { eventCategory: { select: { name: true } } } }, payerAuthor: { select: { canonicalName: true } } },
  });
  return [
    cols.map((c) => headerOf(c, headers)),
    ...bills.map((b) =>
      cols.map((c) => {
        switch (c.key) {
          case "billDate": return date(b.billDate);
          case "merchantName": return sheetText(b.merchantName ?? "");
          case "totalAmount": return b.totalAmount ? Number(b.totalAmount) : "";
          case "currency": return b.currency;
          case "amountCzk": return b.amountCzk ? Number(b.amountCzk) : "";
          case "categories": return b.categories.map((x) => x.eventCategory.name).join(", ");
          case "payer": return b.payerAuthor?.canonicalName ?? "";
          case "paymentChannel": return b.paymentChannel ?? "";
          case "paid": return b.paidAt ? date(b.paidAt) : "";
          case "status": return BILL_STATUS[b.status] ?? b.status;
          case "notes": return sheetText(b.notes ?? "");
          case "file": return b.exportFilename ?? b.displayFilename ?? b.originalFilename;
          default: return "";
        }
      }),
    ),
  ];
}

/** Writes one export now. Records the result on the export; returns it (never throws). */
export async function runSheetExport(id: string): Promise<{ ok: boolean; sheetId?: string; rows?: number; error?: string }> {
  const x = await prisma.sheetExport.findUnique({ where: { id }, include: { event: true } });
  if (!x) return { ok: false, error: "not_found" };
  try {
    const rows = x.kind === "bills" ? await billRows(x.eventId, x.columns, x.headers) : x.kind === "orders" ? await orderRowsFor(x.eventId, x.columns, x.headers) : await participantRows(x.eventId, x.columns, x.headers);
    let sheetId = x.sheetId;
    if (sheetId) await writeManifestValues(x.eventId, sheetId, rows);
    else {
      const folder = exportFolder(x.event, x.kind === "bills" ? "manifest" : x.kind === "orders" ? "tickets" : "participantsList");
      if (!folder) throw new Error("no_export_folder");
      sheetId = await createManifestSheet(x.eventId, folder, `${x.name} – ${x.event.name}`, rows);
    }
    await prisma.sheetExport.update({ where: { id }, data: { sheetId, lastRunAt: new Date(), lastError: null } });
    return { ok: true, sheetId, rows: rows.length - 1 };
  } catch (err) {
    const code = (err as { code?: string })?.code ?? (err instanceof Error ? err.message : String(err));
    await prisma.sheetExport.update({ where: { id }, data: { lastRunAt: new Date(), lastError: String(code).slice(0, 200) } });
    return { ok: false, error: String(code).slice(0, 200) };
  }
}

/** Prague wall clock (hours, minutes) and today's date there. */
function pragueNow(now: Date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** Scheduled exports due now: every N hours since the last run, or daily once the time of day has passed. */
export function isDue(x: { everyHours: number | null; dailyAt: string | null; lastRunAt: Date | null }, now: Date): boolean {
  if (x.everyHours && (!x.lastRunAt || now.getTime() - x.lastRunAt.getTime() >= x.everyHours * 3600_000 - 60_000)) return true;
  if (x.dailyAt && /^\d{1,2}:\d{2}$/.test(x.dailyAt)) {
    const [h, m] = x.dailyAt.split(":").map(Number);
    const p = pragueNow(now);
    if (p.minutes < h * 60 + m) return false;
    return !x.lastRunAt || pragueNow(x.lastRunAt).day !== p.day || pragueNow(x.lastRunAt).minutes < h * 60 + m;
  }
  return false;
}

export async function dueExports(now = new Date()): Promise<string[]> {
  const rows = await prisma.sheetExport.findMany({ where: { active: true, event: { status: "active" }, OR: [{ everyHours: { not: null } }, { dailyAt: { not: null } }] }, select: { id: true, everyHours: true, dailyAt: true, lastRunAt: true } });
  return rows.filter((x) => isDue(x, now)).map((x) => x.id);
}
