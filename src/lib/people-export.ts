// Exporty do tabulek for the whole organization (2026-12-01): the Lidé database into a Google Sheet, like an event's
// exports (columns in order, own names, a schedule or "run now"), with the person's years of membership:
//   "columns" -- a column per membership year, "ANO" when registered that year (empty otherwise);
//   "list"    -- one column "Roky registrace": "2025, 2026, 2027";
//   "rows"    -- a row per person and year (a person never registered: one row without a year), APPEND-ONLY: the
//                sheet keeps every version -- a row is added only when that person-year changed (a history).
// The Drive / Sheets access is the organization's latest membership year's (its Drive settings); the sheet is given
// by its address and must be shared with that account.
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getDriveIdentity, getSheetsClient, sheetText, writeManifestValues } from "@/lib/drive";
import { profileValues, readStructure } from "@/lib/portal-rules";
import { profileCalculated } from "@/lib/calculated-display";
import { guardianSlotValues, type GuardianIn } from "@/lib/field-resolver";
import { guardianSlots as clampSlots } from "@/lib/org-features";
import { inputOptions, readGuardianSettings } from "@/lib/guardian-fields";
import { formatFieldValue } from "@/lib/participant-fields";
import { isDue } from "@/lib/sheet-export";
import { currentConditions } from "@/lib/automation";
import { withMembers } from "@/lib/children";
import { effectivePriceCzk } from "@/lib/document-variables";
import { docState, RECEIVED_WHERE } from "@/lib/registration-status";
import { profileDocuments } from "@/lib/person-documents";
import { detailsDocuments } from "@/lib/details-documents";

export type YearMode = "columns" | "list" | "rows";
export const YEAR_MODES: YearMode[] = ["columns", "list", "rows"];
export type PeopleColumn = { key: string; label: string; used?: boolean; group?: string };

const PERSON_COLUMNS: [string, string][] = [
  ["p:name", "Jméno a příjmení"],
  ["p:first", "Jméno"],
  ["p:last", "Příjmení"],
  ["p:dob", "Datum narození"],
  ["p:age", "Věk"],
  ["p:adult", "Dospělý"],
  ["p:external", "Mimo organizaci"],
  ["p:active", "Aktivní"],
  ["p:family", "Rodina"],
  ["p:contact", "Kontaktní e-mail"],
  ["p:portal", "Má odkaz do portálu"],
];
// Per membership year (2026-12-02): the registration's price, whether the payment document is in and whether
// it is "Kompletní" (the participants list's column: accepted + every tracked document). In "columns" / "list"
// one column per year each, in "rows" one column for the row's year.
const YEAR_COLUMNS: [string, string][] = [
  ["y:amount", "Částka"],
  ["y:paid", "Zaplaceno"],
  ["y:complete", "Kompletní"],
];
type YearInfo = { amount: string; paid: string; complete: string; docs: Map<string, string> };
const DOC_TEXT = { received: "přijato", pending: "ke kontrole", rejected: "zamítnuto", none: "chybí" } as const;
// A document type across years: its permanent template's key, else its name (each year's event has its own copy).
const docId = (d: { key: string | null; name: string }) => d.key ?? `n:${d.name}`;
const isTracked = (d: { data: unknown }) => !(d.data as { staticAttachment?: unknown } | null)?.staticAttachment;

/** The membership years' document types that are per year (active, not permanent -- those are one column of the
 *  person, "d:<key>" --, not the payment, not a static attachment), once each. */
async function yearDocTypes(organizationId: string): Promise<{ id: string; name: string }[]> {
  const rows = await prisma.eventListItem.findMany({
    where: { kind: "document", active: true, event: { organizationId, kind: "membership", membershipYear: { not: null } } },
    select: { id: true, key: true, name: true, data: true, event: { select: { paymentDocTypeId: true } } },
    orderBy: [{ event: { startDate: "asc" } }, { sortOrder: "asc" }],
  });
  return [...new Map(rows.filter((d) => !d.key && d.id !== d.event.paymentDocTypeId && isTracked(d)).map((d) => [docId(d), d.name])).entries()].map(([id, name]) => ({ id, name }));
}

/** person id -> year -> the registration's price / paid / complete (the first registration of the year wins). */
async function yearInfo(organizationId: string): Promise<Map<string, Map<number, YearInfo>>> {
  const out = new Map<string, Map<number, YearInfo>>();
  const events = await prisma.event.findMany({ where: { organizationId, kind: "membership", membershipYear: { not: null } }, orderBy: { startDate: "asc" } });
  for (const e of events) {
    const [priced, cond, parts, types] = await Promise.all([
      withMembers(e),
      currentConditions(e.id),
      prisma.participant.findMany({ where: { eventId: e.id, active: true, childId: { not: null } }, include: { documents: true } }),
      prisma.eventListItem.findMany({ where: { eventId: e.id, kind: "document", active: true }, select: { id: true, key: true, name: true, data: true } }),
    ]);
    // The documents as the participants list sees them: received on the registration, from the profile, or filled details.
    const [fromProfile, fromDetails] = await Promise.all([profileDocuments(parts), detailsDocuments(parts.map((p) => p.id))]);
    const tracked = types.filter((d) => d.id !== e.paymentDocTypeId && isTracked(d));
    for (const p of parts) {
      const mine = out.get(p.childId!) ?? new Map<number, YearInfo>();
      if (mine.has(e.membershipYear!)) continue;
      const c = cond.get(p.id);
      const price = p.acceptedPriceCzk ?? effectivePriceCzk({ ...p, customFieldValues: p.customFieldValues as Record<string, string> | null, guardians: [] }, priced);
      const all = [...p.documents, ...(fromProfile.get(p.id) ?? []), ...(fromDetails.get(p.id) ?? [])];
      const docs = new Map(tracked.map((d) => [docId(d), DOC_TEXT[docState(all, d.id).state]]));
      mine.set(e.membershipYear!, { amount: price == null ? "" : String(price), paid: !e.paymentDocTypeId ? "" : c?.has("paid") ? "ANO" : "NE", complete: c?.has("complete") ? "ANO" : "NE", docs });
      out.set(p.childId!, mine);
    }
  }
  return out;
}

/** person id -> the long-term documents (template keys) received with a registration of ANY event of the
 *  organization -- e.g. imported with Registrace 2026, or uploaded with a later registration or a camp. */
async function receivedLongTerm(organizationId: string): Promise<Map<string, Set<string>>> {
  const rows = await prisma.participantDocument.findMany({
    where: { ...RECEIVED_WHERE, eventListItem: { key: { not: null }, event: { organizationId } }, participant: { childId: { not: null } } },
    select: { eventListItem: { select: { key: true } }, participant: { select: { childId: true } } },
  });
  const out = new Map<string, Set<string>>();
  for (const r of rows) {
    const set = out.get(r.participant.childId!) ?? new Set<string>();
    set.add(r.eventListItem.key!);
    out.set(r.participant.childId!, set);
  }
  return out;
}

const GUARDIAN_PROPS: [string, string][] = [["name", "jméno"], ["email", "e-mail"], ["phone", "telefon"], ["relation", "vztah"]];
const date = (d: Date | null) => (d ? d.toLocaleDateString("cs-CZ", { timeZone: "Europe/Prague" }) : "");
const yearsOld = (d: Date | null) => {
  if (!d) return "";
  const now = new Date();
  return String(now.getFullYear() - d.getFullYear() - (now.getMonth() * 100 + now.getDate() < d.getMonth() * 100 + d.getDate() ? 1 : 0));
};

async function orgData(organizationId: string) {
  const [org, templates, people, docTemplates, membership] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { portalProfileSections: true, guardianSlots: true, guardianProps: true } }),
    prisma.participantFieldTemplate.findMany({ where: { organizationId, active: true, NOT: { fieldType: "image" } }, orderBy: [{ portalSortOrder: { sort: "asc", nulls: "last" } }, { label: "asc" }] }),
    prisma.child.findMany({
      where: { organizationId },
      orderBy: [{ lastName: "asc" }, { name: "asc" }],
      include: { guardians: true, family: { select: { name: true, portalToken: true } }, documents: { where: { revokedAt: null }, select: { docKey: true } }, participants: { select: { registrationStatus: true, event: { select: { kind: true, membershipYear: true } } } } },
    }),
    prisma.listTemplate.findMany({ where: { organizationId, kind: "document", key: { not: null } }, select: { key: true, name: true } }),
    prisma.event.findMany({ where: { organizationId, kind: "membership", membershipYear: { not: null } }, select: { membershipYear: true } }),
  ]);
  const years = [...new Set(membership.map((e) => e.membershipYear!))].sort((a, b) => a - b);
  return { org, templates, people, docTemplates, years };
}

/** The columns a people export can have, grouped like everywhere (the person, the structure's sections,
 *  guardians, documents). The year columns follow the year mode and aren't picked. */
export async function availablePeopleColumns(organizationId: string): Promise<{ columns: PeopleColumn[]; groups: { id: string; label: string }[]; years: number[] }> {
  const [{ org, templates, docTemplates, years }, yearDocs] = await Promise.all([orgData(organizationId), yearDocTypes(organizationId)]);
  const structure = readStructure(org.portalProfileSections);
  const own = new Set(structure.filter((s) => !s.builtin).map((s) => s.key));
  const sectionOf = (t: { profileSection: string | null; level: string }) => (t.profileSection && own.has(t.profileSection) ? t.profileSection : t.level === "detailed" ? "detailed" : "basic");
  const guardianOwn = readGuardianSettings(org.guardianProps).fields;
  const columns: PeopleColumn[] = [
    ...PERSON_COLUMNS.map(([key, label]) => ({ key, label, used: ["p:name", "p:dob", "p:family", "p:contact"].includes(key), group: "person" })),
    ...templates.map((t) => ({ key: `f:${t.key}`, label: t.label, used: false, group: `s:${sectionOf(t)}` })),
    ...Array.from({ length: clampSlots(org.guardianSlots) }, (_, i) => i + 1).flatMap((n) => [
      ...GUARDIAN_PROPS.map(([p, l]) => ({ key: `g:guardian${n}_${p}`, label: `Zástupce ${n} – ${l}`, used: n === 1, group: "guardians" })),
      ...guardianOwn.map((f) => ({ key: `g:guardian${n}_${f.key}`, label: `Zástupce ${n} – ${f.label}`, used: false, group: "guardians" })),
    ]),
    ...YEAR_COLUMNS.map(([key, label]) => ({ key, label, used: false, group: "years" })),
    ...yearDocs.map((d) => ({ key: `y:doc:${d.id}`, label: `Dokument ${d.name}`, used: false, group: "years" })),
    ...[...new Map(docTemplates.map((d) => [d.key!, d.name])).entries()].map(([key, name]) => ({ key: `d:${key}`, label: `Dokument: ${name}`, used: false, group: "documents" })),
  ];
  const groups = [
    { id: "person", label: "Osoba" },
    ...structure.map((s) => ({ id: `s:${s.key}`, label: s.label })),
    { id: "guardians", label: "Zástupci" },
    { id: "years", label: "Členské roky (za každý rok)" },
    { id: "documents", label: "Trvalé dokumenty" },
  ].filter((g) => columns.some((c) => c.group === g.id));
  return { columns, groups, years };
}

const headerOf = (c: PeopleColumn, headers: unknown) => {
  const h = headers && typeof headers === "object" ? (headers as Record<string, unknown>)[c.key] : undefined;
  return typeof h === "string" && h.trim() ? h.trim() : c.label;
};

/** The sheet's rows: header + one row per person (or per person and year), with a stable key each. */
export async function peopleRows(organizationId: string, chosen: string[], headers: unknown, mode: YearMode): Promise<{ header: string[]; rows: { key: string; values: string[] }[] }> {
  const { org, templates, people, years } = await orgData(organizationId);
  const { columns } = await availablePeopleColumns(organizationId);
  const cols = (chosen.length ? chosen : columns.filter((c) => c.used).map((c) => c.key)).map((k) => columns.find((c) => c.key === k)).filter((c): c is PeopleColumn => !!c);
  const yearCols = cols.filter((c) => c.key.startsWith("y:"));
  const plain = cols.filter((c) => !c.key.startsWith("y:"));
  const info = yearCols.length ? await yearInfo(organizationId) : new Map<string, Map<number, YearInfo>>();
  const yearCell = (personId: string, y: number, c: PeopleColumn): string => {
    const i = info.get(personId)?.get(y);
    if (!i) return "";
    if (c.key.startsWith("y:doc:")) return i.docs.get(c.key.slice(6)) ?? "";
    return (i[c.key.slice(2) as "amount" | "paid" | "complete"] as string) ?? "";
  };
  const longTerm = cols.some((c) => c.key.startsWith("d:")) ? await receivedLongTerm(organizationId) : new Map<string, Set<string>>();
  const guardianOwn = readGuardianSettings(org.guardianProps).fields;
  const tplOf = new Map(templates.map((t) => [t.key, t]));
  const header = [
    ...(mode === "rows" ? ["Rok", "Stav registrace"] : []),
    ...plain.map((c) => headerOf(c, headers)),
    ...(mode === "rows" ? yearCols.map((c) => headerOf(c, headers)) : []),
    ...(mode === "columns" ? years.flatMap((y) => [`Registrace ${y}`, ...yearCols.map((c) => `${headerOf(c, headers)} ${y}`)]) : []),
    ...(mode === "list" ? ["Roky registrace", ...years.flatMap((y) => yearCols.map((c) => `${headerOf(c, headers)} ${y}`))] : []),
  ];
  const rows: { key: string; values: string[] }[] = [];
  for (const p of people) {
    const values = profileValues(p);
    const calc = profileCalculated(templates, { ...p, guardians: p.guardians });
    const g = guardianSlotValues(p.guardians as GuardianIn[], clampSlots(org.guardianSlots), guardianOwn.map((f) => f.key), Object.fromEntries(guardianOwn.map((f) => [f.key, inputOptions(f)])));
    const docs = new Set(p.documents.map((d) => d.docKey));
    const regs = p.participants.filter((x) => x.event.kind === "membership" && x.event.membershipYear);
    const yearsOf = [...new Set(regs.map((x) => x.event.membershipYear!))].sort((a, b) => a - b);
    const contact = p.guardians.find((x) => x.receivesCommunications)?.email ?? p.guardians[0]?.email ?? "";
    const cell = (c: PeopleColumn): string => {
      const k = c.key;
      if (k === "p:name") return p.name;
      if (k === "p:first") return p.firstName ?? "";
      if (k === "p:last") return p.lastName ?? "";
      if (k === "p:dob") return date(p.dateOfBirth);
      if (k === "p:age") return yearsOld(p.dateOfBirth);
      if (k === "p:adult") return p.isAdult ? "ANO" : "";
      if (k === "p:external") return p.external ? "ANO" : "";
      if (k === "p:active") return p.leftAt ? "" : "ANO";
      if (k === "p:family") return p.family?.name ?? "";
      if (k === "p:contact") return contact;
      if (k === "p:portal") return p.portalToken || p.family?.portalToken ? "ANO" : "";
      if (k.startsWith("f:")) {
        const key = k.slice(2);
        if (calc[key]) return calc[key].value;
        const t = tplOf.get(key);
        const v = values[key] ?? "";
        return t && v ? formatFieldValue(v, t.fieldType as never, t.options).replace(/^—$/, "") : v;
      }
      if (k.startsWith("g:")) return g[k.slice(2)] ?? "";
      // A permanent document: kept on the person, or received in any membership year's registration.
      if (k.startsWith("d:")) return docs.has(k.slice(2)) || longTerm.get(p.id)?.has(k.slice(2)) ? "ANO" : "";
      return "";
    };
    const base = plain.map((c) => sheetText(cell(c)));
    if (mode === "rows") {
      if (!regs.length) rows.push({ key: `${p.id}|`, values: ["", "", ...base, ...yearCols.map(() => "")] });
      for (const y of yearsOf) {
        const st = regs.filter((x) => x.event.membershipYear === y).some((x) => x.registrationStatus === "accepted") ? "přijatá" : "čeká";
        rows.push({ key: `${p.id}|${y}`, values: [String(y), st, ...base, ...yearCols.map((c) => yearCell(p.id, y, c))] });
      }
    } else if (mode === "columns") rows.push({ key: p.id, values: [...base, ...years.flatMap((y) => [yearsOf.includes(y) ? "ANO" : "", ...yearCols.map((c) => yearCell(p.id, y, c))])] });
    else rows.push({ key: p.id, values: [...base, yearsOf.join(", "), ...years.flatMap((y) => yearCols.map((c) => yearCell(p.id, y, c)))] });
  }
  return { header, rows };
}

/** The event whose Drive access an organization export uses: the latest membership year (else the latest event). */
export async function exportDriveEvent(organizationId: string): Promise<{ id: string; name: string } | null> {
  return (
    (await prisma.event.findFirst({ where: { organizationId, kind: "membership" }, orderBy: { startDate: "desc" }, select: { id: true, name: true } })) ??
    (await prisma.event.findFirst({ where: { organizationId }, orderBy: { startDate: "desc" }, select: { id: true, name: true } }))
  );
}
export async function exportShareWith(organizationId: string): Promise<{ email: string | null; event: string | null }> {
  const ev = await exportDriveEvent(organizationId);
  if (!ev) return { email: null, event: null };
  const id = await getDriveIdentity(ev.id).catch(() => null);
  return { email: id?.email ?? null, event: ev.name };
}

const hash = (v: string[]) => createHash("sha1").update(JSON.stringify(v)).digest("hex").slice(0, 16);

/** Writes one people export now; records the result on it; never throws. "rows" appends only what changed. */
export async function runPeopleExport(id: string): Promise<{ ok: boolean; rows?: number; error?: string }> {
  const x = await prisma.orgSheetExport.findUnique({ where: { id } });
  if (!x) return { ok: false, error: "not_found" };
  try {
    if (!x.sheetId) throw new Error("no_sheet");
    const ev = await exportDriveEvent(x.organizationId);
    if (!ev) throw new Error("no_event");
    const mode = (YEAR_MODES.includes(x.yearMode as YearMode) ? x.yearMode : "columns") as YearMode;
    const { header, rows } = await peopleRows(x.organizationId, x.columns, x.headers, mode);
    let written = rows.length;
    if (mode !== "rows") {
      await writeManifestValues(ev.id, x.sheetId, [header, ...rows.map((r) => r.values)]);
      await prisma.orgSheetExport.update({ where: { id }, data: { lastRunAt: new Date(), lastError: null } });
    } else {
      // History: the first run writes everything; then only new / changed person-years, each with the time it was written.
      const state = (x.appendState && typeof x.appendState === "object" ? x.appendState : {}) as { sheetId?: string; header?: string; rows?: Record<string, string> };
      const fullHeader = ["Zapsáno", ...header];
      const now = new Date().toLocaleString("cs-CZ", { timeZone: "Europe/Prague" });
      const fresh = state.sheetId !== x.sheetId || !state.rows;
      const seen = fresh ? {} : { ...state.rows! };
      const add = rows.filter((r) => seen[r.key] !== hash(r.values));
      const lines: string[][] = [];
      if (fresh || state.header !== hash(fullHeader)) lines.push(fullHeader);
      for (const r of add) {
        lines.push([now, ...r.values]);
        seen[r.key] = hash(r.values);
      }
      if (fresh) await writeManifestValues(ev.id, x.sheetId, lines);
      else if (lines.length) {
        const sheets = await getSheetsClient(ev.id);
        await sheets.spreadsheets.values.append({ spreadsheetId: x.sheetId, range: "A1", valueInputOption: "USER_ENTERED", insertDataOption: "INSERT_ROWS", requestBody: { values: lines } });
      }
      written = add.length;
      await prisma.orgSheetExport.update({ where: { id }, data: { lastRunAt: new Date(), lastError: null, appendState: { sheetId: x.sheetId, header: hash(fullHeader), rows: seen } } });
    }
    return { ok: true, rows: written };
  } catch (err) {
    const code = (err as { code?: string })?.code ?? (err instanceof Error ? err.message : String(err));
    await prisma.orgSheetExport.update({ where: { id }, data: { lastRunAt: new Date(), lastError: String(code).slice(0, 200) } });
    return { ok: false, error: String(code).slice(0, 200) };
  }
}

export async function duePeopleExports(now = new Date()): Promise<string[]> {
  const rows = await prisma.orgSheetExport.findMany({ where: { active: true, OR: [{ everyHours: { not: null } }, { dailyAt: { not: null } }] }, select: { id: true, everyHours: true, dailyAt: true, lastRunAt: true } });
  return rows.filter((x) => isDue(x, now)).map((x) => x.id);
}
