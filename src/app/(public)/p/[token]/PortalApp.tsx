"use client";

import { CalcMark } from "@/components/fields/CalcValue";
import { calcSource } from "@/lib/calculated-display";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, Upload } from "lucide-react";
import { MarkdownText } from "@/components/registration/Markdown";
import { OrgFooter, OrgName, type PublicOrg } from "@/components/registration/OrgBrand";
import ThemeToggle from "@/components/registration/ThemeToggle";
import { useEmbed } from "@/components/embed/PublicFrame";
import { apiToken, portalApiFetch, postScrollTop, storeGate } from "@/components/embed/embed-client";
import { toBoolean } from "@/lib/participant-fields";
import { categoryFromAnswer, derivesCategory, previewPrices, type PriceRules } from "@/lib/price-rules";
import FieldInput, { portalInputClass as inputClass } from "@/components/registration/FieldInput";
import PersonPrice, { type CategoryOption, type OddilField } from "@/components/registration/PersonPrice";
import { REGISTRATION_STATES, type RegistrationState } from "@/lib/registration-status";
import { appliesTo, optionsFor } from "@/lib/registration-fields";
import type { FormField } from "@/lib/public-registration";
import TicketForm, { type SaleType, type TableInfo } from "@/components/tickets/TicketForm";
import type { TicketField } from "@/lib/ticket-fields";
import PortalHelp from "@/components/registration/PortalHelp";
import GuardianExtraInputs from "@/components/registration/GuardianExtraInputs";
import FieldShell, { fieldProblem } from "@/components/registration/FieldShell";
import type { GuardianFieldDef } from "@/lib/guardian-fields";

// The parent portal UI (docs/registration-portal-spec.md G, portal v2:
// docs/registration-slice3-spec.md F). Two columns on desktop -- the person /
// family on the left, registrations on the right -- one column on a phone.
// Data from /api/portal/<token> (src/lib/portal-server.ts); every request
// carries the birth-date cookie.
type Access = "edit" | "approval" | "read" | "hidden";
// section (2026-10-22): the profile page card it sits in -- basic / detailed (by level) or one of the
// organization's own (Data.profileSections); summary: shown on the family overview card.
// requiredBy: the name of an upcoming registration's event that requires this field.
type Field = { key: string; label: string; access: Access; fieldType: string; options: unknown; value: string; pending: string | null; level: "basic" | "detailed"; section: string; summary: boolean; requiredBy: string | null };
type Guardian = { name: string | null; email: string; relationship: string | null; phone: string | null; receivesCommunications: boolean; extra?: Record<string, string> };
// publicTitle: the event's own name for parents (2026-11-29) -- wins over "Členství <year>" and the name.
export type EventRef = { name: string; publicTitle?: string | null; startDate: string; endDate: string; kind: "event" | "membership"; membershipYear: number | null };
type DocFile = { id: string | null; date: string; person?: boolean } | null;
// top: a field block shown at the top of the card (values only, e.g. "Člen Záře, nižší cena 3 000 Kč").
type CardSection = { kind: "event" | "status" | "category" | "documents" | "resend" | "payment" | "fields"; title?: string | null; top?: boolean; items?: { label: string; value: string }[] };
export type Registration = {
  participantId: string;
  event: EventRef & { location: string | null; info: string | null; variables?: { label: string; value: string }[] };
  status: "pending" | "accepted";
  // Status filter (slice 4 #3, src/lib/registration-status.ts).
  state: RegistrationState;
  note: string | null;
  category: string | null;
  // paid: null = the event has no payment document type (slice 4 #5).
  // bankCheck: the event confirms payments from its Fio account; paidViaBank = when (docs/bank-payments-design.md).
  payment: { priceCzk: number | null; account: string | null; variableSymbol: string; qrDataUrl: string | null; paid: boolean | null; bankCheck?: boolean; paidViaBank?: string | null } | null;
  // fromProfile: received through the person's permanent document (slice 6 #4).
  documents: { typeId: string; name: string; sent: DocFile; received: DocFile; fromDetails?: boolean; fromProfile: { event: string | null } | null; review: "pending" | "rejected" | null; reviewNote: string | null; canUpload: boolean; canGenerate?: boolean }[];
  resend: { left: number } | null;
  sections: CardSection[];
  // Two-step events, after acceptance: the rest of the event's fields ("Doplňte údaje").
  details?: { fields: StepField[]; missing: number } | null;
};
// One person of the link (a child link has one, a family link every member).
type Member = {
  id: string;
  name: string;
  isAdult: boolean;
  // "Už nebude chodit" (slice 8 #2): inactive since (null = active).
  leftAt: string | null;
  leftNote: string | null;
  profile: { fields: Field[]; guardians: Guardian[]; guardiansPending: Guardian[] | null; guardianFields?: GuardianFieldDef[] };
  registrations: Registration[];
  history: (EventRef & { id: string; status: "pending" | "accepted" })[];
};
// For the live price of a registration (src/lib/portal-server.ts registrationPricing).
type Pricing = {
  rules: PriceRules | null;
  memberPriceCzk: number | null;
  nonMemberPriceCzk: number | null;
  eventStart: string;
  alreadyRegistered: number;
  inFamily: boolean;
  oddil: OddilField | null;
  members: { id: string; isAdult: boolean; isMember: boolean; categories: CategoryOption[] }[];
};
// The registration step (slice 5 #3): the event's required fields for one person.
type StepField = { key: string; label: string; fieldType: string; options: unknown; source: "profile" | "event"; access: "edit" | "approval" | null; value: string; required?: boolean; hint?: string | null };
type Step = { fields: StepField[]; reviewTick: boolean };
type Data = {
  kind: "child" | "family";
  name: string;
  members: Member[];
  profileSections: { key: string; label: string }[];
  structure?: { key: string; label: string; builtin?: boolean }[];
  contacts: { name: string | null; email: string; phone: string | null; member: string | null }[];
  available: (EventRef & { id: string; registrationDeadline: string | null; location: string | null; info: string | null; memberIds: string[]; pricing: Pricing; steps: Record<string, Step> })[];
  // "Přidat člena rodiny" (slice 8 #1): family links only.
  addMember: { fields: FormField[] } | null;
  // Veřejné akce with tickets on sale (adults' links only).
  tickets: { id: string; name: string; startDate: string; endDate: string; location: string | null; info: string | null; maxPerOrder: number; texts: Record<string, string>; showLeft: boolean; tables?: TableInfo | null; fields?: TicketField[]; types: SaleType[]; prefill: { buyerName: string; email: string; phone: string } }[];
};
type T = (key: string, vars?: Record<string, string>) => string;

const btnPrimary = "rounded-lg bg-ember px-4 py-2.5 text-[15px] font-medium text-white hover:bg-ember-hover disabled:opacity-50";
const btn = "rounded-lg border border-mist px-3 py-2 text-[14px] text-ink hover:bg-paper-2 disabled:opacity-50";
const card = "rounded-lg border border-mist bg-paper p-4";
// Event cards (registrations, events to choose from) stand out from the page background.
const eventCard = "rounded-lg border border-mist bg-paper-2 p-4 shadow-sm";
const h2 = "text-[13px] font-semibold uppercase tracking-wide text-ink-secondary";
const date = (d: string | null) => (d ? new Date(d).toLocaleDateString("cs-CZ", { timeZone: "UTC" }) : "—");
const chip = (on: boolean) => "rounded-full border px-3 py-1 text-[14px] " + (on ? "border-ember bg-ember/15 text-ink" : "border-mist text-ink-secondary hover:text-ink");
// Card pills: done / waiting for us / missing.
const pill = (k: "ok" | "wait" | "missing") =>
  "shrink-0 rounded-full px-2.5 py-0.5 text-[12.5px] font-medium " + (k === "ok" ? "bg-pine/15 text-pine" : k === "wait" ? "bg-amber-500/15 text-amber-700" : "bg-red-500/15 text-red-700");
const range = (e: { startDate: string; endDate: string }) => (date(e.startDate) === date(e.endDate) ? date(e.startDate) : `${date(e.startDate)} – ${date(e.endDate)}`);

// Portal chips: "Čeká na potvrzení" = not accepted yet OR waiting, so a pending registration
// with something missing shows under both "Chybí…" and "Čeká…" (the states themselves are exclusive).
const inState = (r: { state: RegistrationState; status: string }, st: RegistrationState) => r.state === st || (st === "waiting" && r.status === "pending");

export default function PortalApp({
  token,
  org,
  embed = false,
  help,
  strings,
  previewApi,
}: {
  token: string;
  org: PublicOrg;
  embed?: boolean;
  help?: { recovery: boolean; joinHref: string | null };
  strings: Record<string, string>;
  // "Zobrazit jako rodič" (2026-11-29): the admin's read-only preview -- data from /api/portal-preview/<target>,
  // every write refused before it leaves the browser (embed-client.ts), and that address has no write routes.
  previewApi?: string;
}) {
  const t = useCallback(
    (key: string, vars?: Record<string, string>) => {
      let s = strings[key] ?? key;
      for (const [k, v] of Object.entries(vars ?? {})) s = s.replace(`{${k}}`, v);
      return s;
    },
    [strings]
  );
  const api = previewApi ?? `/api/portal/${token}`;
  const [phase, setPhase] = useState<"loading" | "gate" | "ready" | "unavailable">("loading");
  const [data, setData] = useState<Data | null>(null);
  const [memberId, setMemberId] = useState<string | null>(null);
  // Family link: a picked member also filters "Moje přihlášky" (slice 4 #1); "Všichni" shows all.
  const [onlyMember, setOnlyMember] = useState(false);
  const [stateFilter, setStateFilter] = useState<RegistrationState | "all">("all");
  // Shown after a portal registration (slice 4 #10): pending / accepted / accepted + sent.
  const [registered, setRegistered] = useState<string | null>(null);
  // A person's profile page (#profil-<id>): the browser's back button returns to the overview.
  const [profileId, setProfileId] = useState<string | null>(null);
  useEffect(() => {
    const read = () => setProfileId(/^#profil-(.+)$/.exec(location.hash)?.[1] ?? null);
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);
  const openProfile = (id: string) => {
    history.pushState({ portalProfile: true }, "", `#profil-${id}`);
    setProfileId(id);
  };
  const closeProfile = () => {
    if (history.state?.portalProfile) history.back();
    else {
      history.replaceState(null, "", location.pathname + location.search);
      setProfileId(null);
    }
  };

  const load = useCallback(async () => {
    const res = await portalApiFetch(api, { cache: "no-store" }).catch(() => null);
    if (res?.status === 401) return setPhase("gate");
    if (!res?.ok) return setPhase("unavailable");
    setData(await res.json());
    setPhase("ready");
  }, [api]);
  useEffect(() => {
    load();
  }, [load]);
  // Embedded: every "page" change (gate -> portal, registered, another member) scrolls the frame into view.
  useEffect(() => {
    if (embed && phase !== "loading") postScrollTop();
  }, [embed, phase, registered, memberId, profileId]);
  const profileMember = data?.members.find((m) => m.id === profileId) ?? null;

  const evName = (e: EventRef) => e.publicTitle || (e.kind === "membership" ? t("portal.membership", { year: String(e.membershipYear ?? "") }) : e.name);
  // Inactive people (slice 8 #2) sit in the folded "Neaktivní" section, not among the chips.
  const active = data?.members.filter((m) => !m.leftAt) ?? [];
  const inactive = data?.members.filter((m) => m.leftAt) ?? [];
  const member = data ? (data.members.find((m) => m.id === memberId) ?? active[0] ?? data.members[0]) : null;
  const many = (data?.members.length ?? 0) > 1;
  const shown = data && member ? data.members.filter((m) => !onlyMember || m.id === member.id) : [];
  const shownRegs = shown.flatMap((m) => m.registrations.map((r) => ({ m, r })));

  return (
    <div className="pub-container mx-auto w-full max-w-6xl p-4 pb-16">
      <ThemeToggle label={t("portal.toggleTheme")} />
      {/* Also above the birth-date gate: a parent sees whose portal it is before typing anything. */}
      <OrgName org={org} />
      <p className="text-[12px] uppercase tracking-wide text-ink-secondary">{t("portal.title")}</p>
      {phase === "loading" && <p className="mt-6 text-[14px] text-ink-secondary">{t("portal.loading")}</p>}
      {phase === "unavailable" && <p className="mt-6 text-[15px] text-ink">{t("portal.unavailable")}</p>}
      {phase === "gate" && <Gate api={api} t={t} onPassed={load} />}
      {(phase === "gate" || phase === "unavailable") && help && <PortalHelp token={token} recovery={help.recovery} joinHref={help.joinHref} t={t} />}
      {phase === "ready" && data && profileMember && (
        <ProfilePage key={profileMember.id} api={api} member={profileMember} sections={data.profileSections} structure={data.structure} t={t} onSaved={load} onBack={closeProfile} />
      )}
      {phase === "ready" && data && member && !profileMember && (
        <>
          <h1 className="mb-5 mt-1 text-[24px] font-semibold text-ink">{data.name}</h1>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className="flex flex-col gap-4">
              {many && (
                <section className={card + " flex flex-col gap-3"}>
                  <h2 className={h2}>{t("portal.family")}</h2>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => setOnlyMember(false)} className={chip(!onlyMember)}>
                      {t("portal.everyone")}
                    </button>
                    {active.map((m) => (
                      <button
                        key={m.id}
                        onClick={() => {
                          setMemberId(m.id);
                          setOnlyMember(true);
                        }}
                        className={chip(onlyMember && m.id === member.id)}
                      >
                        {m.name}
                      </button>
                    ))}
                  </div>
                  {data.contacts.length > 0 && (
                    <p className="text-[13px] text-ink-secondary [overflow-wrap:anywhere]">
                      {t("portal.contacts")}: {data.contacts.map((c) => (c.member ? `${c.member} (${c.email})` : c.name ? `${c.name} (${c.email})` : c.email)).join(", ")}
                    </p>
                  )}
                  {data.addMember && <AddMember api={api} data={data} fields={data.addMember.fields} t={t} onAdded={load} />}
                </section>
              )}
              {!many && data.addMember && (
                <section className={card + " flex flex-col gap-3"}>
                  <AddMember api={api} data={data} fields={data.addMember.fields} t={t} onAdded={load} />
                </section>
              )}
              {inactive.length > 0 && <Inactive api={api} members={inactive} t={t} onChanged={load} />}
              {/* Each person in short (name, birth date, the organization's overview fields); details on their profile page. */}
              <h2 className={h2}>{t(many ? "portal.members" : "portal.profileOf", { name: member.name })}</h2>
              {(active.length ? active : [member]).map((m) => (
                <MemberCard key={m.id} member={m} t={t} onOpen={() => openProfile(m.id)} />
              ))}
            </div>

            <div className="flex flex-col gap-4">
              {/* What's still missing (2026-11-30): per person -- details an event needs, unpaid registrations,
                  documents to hand in; a click goes where to fix it. */}
              <WhatsMissing members={active.length ? active : [member]} t={t} evName={evName} onOpen={openProfile} />
              {data.available.length > 0 && (
                <>
                  <h2 className={h2}>{t("portal.tab.events")}</h2>
                  <Available
                    api={api}
                    data={data}
                    t={t}
                    evName={evName}
                    onRegistered={(message) => {
                      setRegistered(message);
                      load();
                    }}
                  />
                </>
              )}
              {registered && <p className="rounded-lg border border-pine/40 bg-pine/10 px-3 py-2 text-[14px] text-pine">{registered}</p>}
              {data.tickets.length > 0 && (
                <>
                  <h2 className={h2}>{t("ticketForm.portalTitle")}</h2>
                  {data.tickets.map((e) => (
                    <details key={e.id} className={eventCard}>
                      <summary className="cursor-pointer">
                        <span className="text-[16px] font-semibold text-ink">{e.name}</span>
                        <span className="ml-2 text-[13px] text-ink-secondary">
                          {range(e)}
                          {e.location && ` · ${e.location}`}
                        </span>
                      </summary>
                      <div className="mt-3 flex flex-col gap-3">
                        {e.info && <EventInfo text={e.info} t={t} />}
                        <TicketForm fields={e.fields} types={e.types} maxPerOrder={e.maxPerOrder} texts={e.texts} showLeft={e.showLeft} tables={e.tables} submitUrl={`${api}/tickets`} extraBody={{ eventId: e.id }} prefill={e.prefill} embed={embed} fetcher={portalApiFetch} t={t} />
                      </div>
                    </details>
                  ))}
                </>
              )}
              <h2 className={h2}>{t("portal.tab.registrations")}</h2>
              {shownRegs.length === 0 && <p className="text-[14px] text-ink-secondary">{t("portal.noRegistrations")}</p>}
              {shownRegs.length > 0 && (
                <div className="flex flex-wrap gap-2" role="group" aria-label={t("portal.stateFilter")}>
                  {(["all", ...REGISTRATION_STATES] as const).map((st) => (
                    <button key={st} onClick={() => setStateFilter(st)} className={chip(stateFilter === st)}>
                      {t(`portal.state.${st}`)} ({st === "all" ? shownRegs.length : shownRegs.filter((x) => inState(x.r, st)).length})
                    </button>
                  ))}
                </div>
              )}
              {shownRegs
                .filter((x) => stateFilter === "all" || inState(x.r, stateFilter))
                .map(({ m, r }) => (
                  <RegistrationCard key={r.participantId} api={api} r={r} who={many ? m.name : null} t={t} evName={evName} onChanged={load} />
                ))}
              {shown.some((m) => m.history.length > 0) && (
                <details className={card}>
                  <summary className="cursor-pointer text-[14px] font-medium text-ink">{t("portal.tab.history")}</summary>
                  <ul className="mt-2 flex flex-col gap-1.5 text-[14px]">
                    {shown.flatMap((m) =>
                      m.history.map((h) => (
                        <li key={h.id} className="flex flex-wrap justify-between gap-2">
                          <span className="text-ink">
                            {evName(h)}
                            {many && <span className="text-ink-secondary"> · {m.name}</span>}
                          </span>
                          <span className="text-ink-secondary">{range(h)}</span>
                        </li>
                      ))
                    )}
                  </ul>
                </details>
              )}
            </div>
          </div>
        </>
      )}
      <OrgFooter org={org} label={t("portal.contact")} />
    </div>
  );
}

export function Gate({ api, t, onPassed }: { api: string; t: T; onPassed: () => void }) {
  const embed = useEmbed();
  const [birthDate, setBirthDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await portalApiFetch(`${api}/gate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ birthDate }) }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      // In a frame the cookie may not stick: keep the signed gate value for this tab (x-portal-gate).
      const gate = ((await res.json().catch(() => ({}))) as { gate?: string }).gate;
      if (embed && gate) storeGate(apiToken(api), gate);
      return onPassed();
    }
    if (embed) postScrollTop();
    setError(t(res?.status === 429 ? "portal.gateThrottled" : res?.status === 403 ? "portal.gateWrong" : "portal.unavailable"));
  }
  return (
    <form onSubmit={submit} className={card + " mx-auto mt-6 flex max-w-md flex-col gap-3"}>
      <h1 className="text-[20px] font-semibold text-ink">{t("portal.gateTitle")}</h1>
      <p className="text-[14px] text-ink-secondary">{t("portal.gateHint")}</p>
      <input type="date" required value={birthDate} onChange={(e) => setBirthDate(e.target.value)} className={inputClass} aria-label={t("portal.gateLabel")} />
      {error && <p className="text-[14px] text-red-600">{error}</p>}
      <button type="submit" disabled={busy || !birthDate} className={btnPrimary}>
        {t("portal.gateSubmit")}
      </button>
    </form>
  );
}

// A person on the overview (2026-10-22): name, birth date and the fields the organization put on the
// overview; what's waiting (approval, a field an event needs) and the way to the profile page.
function WhatsMissing({ members, t, evName, onOpen }: { members: Member[]; t: T; evName: (e: EventRef) => string; onOpen: (id: string) => void }) {
  const rows = members.flatMap((m) => {
    const fields = m.profile.fields.filter((f) => !!f.requiredBy && !(f.pending ?? f.value).trim());
    const unpaid = m.registrations.filter((r) => r.payment && r.payment.paid === false);
    const docs = m.registrations.flatMap((r) => r.documents.filter((d) => d.canUpload && !d.received && !d.fromProfile && !d.fromDetails && d.review !== "pending").map((d) => ({ r, d })));
    if (!fields.length && !unpaid.length && !docs.length) return [];
    return [{ m, fields, unpaid, docs }];
  });
  return (
    <section className={card + " flex flex-col gap-2"}>
      <h2 className="text-[16px] font-semibold text-ink">{t("portal.whatsMissing")}</h2>
      {rows.length === 0 && <p className="text-[14px] text-pine">{t("portal.allDone")}</p>}
      {rows.map(({ m, fields, unpaid, docs }) => (
        <div key={m.id} className="flex flex-col gap-1 text-[14px]">
          <strong className="text-ink">{m.name}</strong>
          {fields.length > 0 && (
            <button type="button" onClick={() => onOpen(m.id)} className="text-left text-amber-800 hover:underline">
              {t("portal.missingFields", { n: String(fields.length), events: [...new Set(fields.map((f) => f.requiredBy))].join(", ") })} →
            </button>
          )}
          {unpaid.map((r) => (
            <span key={r.participantId} className="text-amber-800">
              {t("portal.missingPayment", { event: evName(r.event) })}
            </span>
          ))}
          {docs.map(({ r, d }) => (
            <span key={`${r.participantId}-${d.typeId}`} className="text-amber-800">
              {t("portal.missingDocument", { doc: d.name, event: evName(r.event) })}
            </span>
          ))}
        </div>
      ))}
    </section>
  );
}

function MemberCard({ member, t, onOpen }: { member: Member; t: T; onOpen: () => void }) {
  const fields = member.profile.fields;
  const birth = fields.find((f) => f.key === "datum_narozeni")?.value;
  const extra = fields.filter((f) => f.summary && !["participant_first_name", "participant_last_name", "datum_narozeni"].includes(f.key) && f.value);
  const pending = fields.filter((f) => f.pending !== null).length + (member.profile.guardiansPending ? 1 : 0);
  const missing = fields.filter((f) => !!f.requiredBy && !(f.pending ?? f.value).trim()).length;
  return (
    <section className={card + " flex flex-wrap items-center justify-between gap-3"}>
      <div className="min-w-0">
        <h3 className="text-[16px] font-semibold text-ink">
          {member.name}
          <span className="ml-2 rounded-full bg-paper-2 px-2 py-0.5 align-middle text-[11.5px] font-normal text-ink-secondary">{t(member.isAdult ? "portal.ageAdult" : "portal.ageChild")}</span>
        </h3>
        <p className="text-[13px] text-ink-secondary">
          {[birth && /^\d{4}-\d{2}-\d{2}$/.test(birth) ? t("portal.bornOn", { date: date(birth) }) : null, ...extra.map((f) => `${f.label}: ${showValue(f, f.value, t)}`)].filter(Boolean).join(" · ")}
        </p>
        {(pending > 0 || missing > 0) && (
          <p className="text-[12.5px] text-amber-700">
            {[pending > 0 && t("portal.pendingCount", { n: String(pending) }), missing > 0 && t("portal.missingCount", { n: String(missing) })].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>
      <button type="button" onClick={onOpen} className={btn}>
        {t("portal.openProfile")}
      </button>
    </section>
  );
}

// A value as shown (Ano/Ne, a Czech date), "—" when empty.
function showValue(f: Field, v: string, t: T) {
  if (!v) return "—";
  if (f.fieldType === "boolean" || f.fieldType === "consent") return toBoolean(v, f.options) === "true" ? t("portal.yes") : toBoolean(v, f.options) === "false" ? t("portal.no") : v;
  if (f.fieldType === "multi") return v.split("\n").filter(Boolean).join(", ");
  if (f.fieldType === "date" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return date(v);
  return v;
}

// The profile page of one person (2026-10-22): every section -- Základní, Podrobné, the organization's
// own (Šablony -> Účastníci) -- then the guardians and "Už nebude chodit". One save covers all fields.
function ProfilePage({ api, member, sections, structure, t, onSaved, onBack }: { api: string; member: Member; sections: { key: string; label: string }[]; structure?: { key: string; label: string }[]; t: T; onSaved: () => void; onBack: () => void }) {
  const fields = member.profile.fields;
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.key, f.pending ?? f.value])));
  const [guardians, setGuardians] = useState<Guardian[]>(member.profile.guardiansPending ?? member.profile.guardians);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ section: string; text: string } | null>(null);
  // Required by an upcoming registration and still empty -> highlighted.
  const missing = (f: Field) => !!f.requiredBy && !(f.pending ?? f.value).trim();
  // The organization's structure (order and names, 2026-11-30); older data: Základní, Podrobné, own sections.
  const cards = (
    structure?.length
      ? structure.map((s) => ({ key: s.key, title: s.label, hint: s.key === "basic" ? t("portal.profileHint") : s.key === "detailed" ? t("portal.detailedHint") : (null as string | null) }))
      : [
          { key: "basic", title: t("portal.basicTitle"), hint: t("portal.profileHint") },
          { key: "detailed", title: t("portal.detailedTitle"), hint: t("portal.detailedHint") },
          ...sections.map((s) => ({ key: s.key, title: s.label, hint: null as string | null })),
        ]
  ).filter((c) => fields.some((f) => f.section === c.key));

  async function patch(body: object, section: string) {
    setBusy(true);
    setMessage(null);
    const res = await portalApiFetch(`${api}/profile`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, memberId: member.id }) }).catch(() => null);
    setBusy(false);
    setMessage({ section, text: t(res?.ok ? "portal.saved" : "portal.saveFailed") });
    if (res?.ok) onSaved();
  }
  function saveFields(section: string) {
    // Only what changed against what's shown (live value, or the pending one).
    const changed = Object.fromEntries(fields.filter((f) => (f.access === "edit" || f.access === "approval") && values[f.key] !== (f.pending ?? f.value)).map((f) => [f.key, values[f.key]]));
    if (Object.keys(changed).length) patch({ values: changed }, section);
    else setMessage({ section, text: t("portal.nothingChanged") });
  }

  return (
    <div className="mt-2 flex flex-col gap-4">
      <button type="button" onClick={onBack} className="self-start text-[14px] text-ember hover:underline">
        ← {t("portal.backToOverview")}
      </button>
      <h1 className="text-[24px] font-semibold text-ink">{member.name}</h1>
      {cards.map((c) => (
        <section key={c.key} className={card + " flex flex-col gap-3"}>
          <h3 className="flex flex-wrap items-baseline gap-2 text-[16px] font-semibold text-ink">
            {c.title}
            {fields.filter((f) => f.section === c.key && missing(f)).length > 0 && (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[12px] font-medium text-amber-800">{t("portal.missingCount", { n: String(fields.filter((f) => f.section === c.key && missing(f)).length) })}</span>
            )}
          </h3>
          {c.hint && <p className="text-[13px] text-ink-secondary">{c.hint}</p>}
          {fields
            .filter((f) => f.section === c.key)
            .map((f) => {
              const editable = f.access === "edit" || f.access === "approval";
              return (
                <div key={f.key} className={"flex flex-col gap-1 " + (missing(f) ? "rounded-lg border border-amber-500/70 bg-amber-500/10 p-2" : "")}>
                  <span className="text-[13px] text-ink-secondary">
                    {f.label}
                    {/* Calculated (2026-11-29): the ƒ mark, hover = what from -- as in the admin. */}
                    {f.fieldType === "calculated" && <CalcMark info={calcSource(f, fields)} t={t} />}
                    {/* Required by an event the person is registered to: "*", else "nepovinné" (editable fields only). */}
                    {editable && f.fieldType !== "calculated" && (f.requiredBy ? <span className="text-ember"> *</span> : <span className="ml-1 text-[11.5px] italic">({t("portal.fieldOptional")})</span>)}
                    {f.access === "approval" && <span className="ml-1.5 text-[11.5px]">({t("portal.needsApproval")})</span>}
                  </span>
                  {f.fieldType === "calculated" ? (
                    // A calculated field: read-only, worked out from the profile's values as they are edited here.
                    <FieldInput field={f} value="" onChange={() => {}} yesLabel={t("portal.yes")} calc={{ values: { ...values, is_adult: member.isAdult ? "Ano" : "Ne" }, missingLabel: t("portal.calcMissing"), labelOf: (k) => fields.find((x) => x.key === k)?.label ?? k, person: { isAdult: member.isAdult, guardians: member.profile.guardians, emailKeys: fields.filter((x) => x.fieldType === "email").map((x) => x.key) } }} />
                  ) : editable ? (
                    <FieldInput field={f} value={values[f.key] ?? ""} onChange={(v) => setValues((p) => ({ ...p, [f.key]: v }))} yesLabel={t("portal.yes")} />
                  ) : (
                    <span className="text-[15px] text-ink">{showValue(f, f.value, t)}</span>
                  )}
                  {f.pending !== null && <span className="text-[12.5px] text-amber-700">{t("portal.pendingApproval", { value: showValue(f, f.pending, t), old: showValue(f, f.value, t) })}</span>}
                  {missing(f) && <span className="text-[12.5px] text-amber-700">{t("portal.requiredBy", { event: f.requiredBy! })}</span>}
                  {editable && fieldProblem({ ...f, required: false }, values[f.key], false) === "invalid" && <span role="alert" className="text-[12.5px] font-medium text-red-700">{t("portal.fieldInvalid")}</span>}
                </div>
              );
            })}
          {message?.section === c.key && <p className="text-[14px] text-ink">{message.text}</p>}
          {fields.some((f) => f.section === c.key && (f.access === "edit" || f.access === "approval")) && (
            <button onClick={() => saveFields(c.key)} disabled={busy} className={btnPrimary + " self-start"}>
              {t("portal.save")}
            </button>
          )}
        </section>
      ))}

      <section className={card + " flex flex-col gap-3"}>
        {/* An adult (2026-11-26): the first row is their own e-mail and phone -- "Kontakt", not a guardian. */}
        <h3 className="text-[16px] font-semibold text-ink">{t(member.isAdult ? "portal.ownContactTitle" : "portal.guardians")}</h3>
        <p className="text-[13px] text-ink-secondary">
          {member.profile.guardiansPending
            ? t("portal.guardiansPending", { current: member.profile.guardians.map((g) => g.email).join(", ") || "—" })
            : t("portal.guardiansApprovalHint")}
        </p>
        {guardians.map((g, i) => {
          const set = (p: Partial<Guardian>) => setGuardians((prev) => prev.map((x, j) => (j === i ? { ...x, ...p } : x)));
          const own = member.isAdult && i === 0;
          return (
            <Fragment key={i}>
            {member.isAdult && i === 1 && <p className="text-[13px] font-semibold text-ink-secondary">{t("portal.adultGuardiansTitle")}</p>}
            <div className="flex flex-col gap-2 rounded-lg border border-mist p-3">
              {!own && <input placeholder={t("portal.guardianName")} value={g.name ?? ""} onChange={(e) => set({ name: e.target.value })} className={inputClass} />}
              <input type="email" placeholder={t(own ? "portal.ownEmail" : "portal.guardianEmail")} value={g.email} onChange={(e) => set({ email: e.target.value, ...(own && !g.name && { name: member.name }) })} className={inputClass} />
              {!own && <input placeholder={t("portal.guardianRelationship")} value={g.relationship ?? ""} onChange={(e) => set({ relationship: e.target.value })} className={inputClass} />}
              <input type="tel" placeholder={t("portal.guardianPhone")} value={g.phone ?? ""} onChange={(e) => set({ phone: e.target.value })} className={inputClass} />
              <GuardianExtraInputs fields={member.profile.guardianFields ?? []} value={g.extra} onChange={(extra) => set({ extra })} yesLabel={t("portal.yes")} />
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-[14px] text-ink">
                  <input type="checkbox" checked={g.receivesCommunications} onChange={(e) => set({ receivesCommunications: e.target.checked })} />
                  {t("portal.guardianReceives")}
                </label>
                {guardians.length > 1 && !own && (
                  <button type="button" onClick={() => setGuardians((prev) => prev.filter((_, j) => j !== i))} className="text-[14px] text-red-600">
                    {t("portal.remove")}
                  </button>
                )}
              </div>
            </div>
            </Fragment>
          );
        })}
        <button type="button" onClick={() => setGuardians((p) => [...p, { name: "", email: "", relationship: "", phone: "", receivesCommunications: true }])} className="self-start text-[13px] text-ember hover:underline">
          + {t("portal.addGuardian")}
        </button>
        <button type="button" onClick={() => patch({ guardians: guardians.filter((g) => g.email.trim()) }, "guardians")} disabled={busy} className={btnPrimary}>
          {t("portal.saveGuardians")}
        </button>
        {message?.section === "guardians" && <p className="text-[14px] text-ink">{message.text}</p>}
      </section>

      {!member.leftAt && (
        <section className={card + " flex flex-col gap-3"}>
          <Leave key={`leave-${member.id}`} api={api} member={member} t={t} onDone={onSaved} />
        </section>
      )}
    </div>
  );
}

// "Už nebude chodit" (slice 8 #2): confirm + optional note; the person becomes
// inactive (can't be registered), registrations stay for the admin to handle.
function Leave({ api, member, t, onDone }: { api: string; member: Member; t: T; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function confirmLeave() {
    setBusy(true);
    setError(null);
    const res = await portalApiFetch(`${api}/leave`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ memberId: member.id, leave: true, note }) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setError(t("portal.saveFailed"));
    onDone();
  }
  if (!open) {
    return (
      <div className="mt-2 flex flex-col gap-1.5 border-t border-mist pt-3">
        <p className="text-[13px] font-medium text-ink">{t("portal.leaveTitle")}</p>
        <p className="text-[12.5px] text-ink-secondary">{t("portal.leaveExplain", { name: member.name })}</p>
        <button type="button" onClick={() => setOpen(true)} className="self-start rounded-lg border border-red-300 px-3 py-1.5 text-[13px] text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30">
          {t("portal.leave")}
        </button>
      </div>
    );
  }
  return (
    <section className="mt-2 flex flex-col gap-3 border-t border-mist pt-3">
      <p className="text-[14px] text-ink">{t("portal.leaveConfirm", { name: member.name })}</p>
      <label className="text-[13px] text-ink-secondary">
        {t("portal.leaveNote")}
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={2000} className={inputClass + " mt-1"} />
      </label>
      {error && <p className="text-[14px] text-red-600">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={confirmLeave} disabled={busy} className={btnPrimary}>
          {t("portal.leaveSubmit")}
        </button>
        <button type="button" onClick={() => setOpen(false)} disabled={busy} className={btn}>
          {t("portal.cancel")}
        </button>
      </div>
    </section>
  );
}

// The folded "Neaktivní" section (slice 8 #2): "Obnovit" makes the person active again.
function Inactive({ api, members, t, onChanged }: { api: string; members: Member[]; t: T; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  async function restore(id: string) {
    setBusy(true);
    await portalApiFetch(`${api}/leave`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ memberId: id, leave: false }) }).catch(() => null);
    setBusy(false);
    onChanged();
  }
  return (
    <details className={card}>
      <summary className="cursor-pointer text-[14px] font-medium text-ink">{t("portal.inactive", { count: String(members.length) })}</summary>
      <ul className="mt-2 flex flex-col gap-2 text-[14px]">
        {members.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-ink">
              {m.name} <span className="text-[13px] text-ink-secondary">· {t("portal.inactiveSince", { date: date(m.leftAt) })}</span>
            </span>
            <button type="button" onClick={() => restore(m.id)} disabled={busy} className={btn}>
              {t("portal.restore")}
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[12.5px] text-ink-secondary">{t("portal.inactiveHint")}</p>
    </details>
  );
}

// "Přidat člena rodiny" (slice 8 #1): name, birth date, child/adult, the basic
// fields parents may edit for that audience; a child's guardians pre-filled from
// a family member. The person joins the family (no registration); the admin
// sees the family under "Ke kontrole". Nothing is sent.
function AddMember({ api, data, fields, t, onAdded }: { api: string; data: Data; fields: FormField[]; t: T; onAdded: () => void }) {
  const familyGuardians = (): Guardian[] =>
    data.members.find((m) => !m.isAdult && m.profile.guardians.length > 0)?.profile.guardians ??
    data.contacts.map((c) => ({ name: c.name ?? c.member, email: c.email, phone: c.phone, relationship: null, receivesCommunications: true }));
  const [open, setOpen] = useState(false);
  const [person, setPerson] = useState({ firstName: "", lastName: "", birthDate: "", isAdult: false, email: "", phone: "" });
  const [values, setValues] = useState<Record<string, string>>({});
  const [guardians, setGuardians] = useState<Guardian[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const mine = fields.filter((f) => appliesTo(f.audience, person.isAdult));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const body = { person: { ...person, values }, guardians: person.isAdult ? [] : guardians.filter((g) => g.email.trim()) };
    const res = await portalApiFetch(`${api}/members`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setMessage(t(res?.status === 400 ? "portal.addMemberInvalid" : res?.status === 429 ? "portal.addMemberThrottled" : "portal.saveFailed"));
    setOpen(false);
    setMessage(t("portal.addMemberDone"));
    onAdded();
  }

  if (!open) {
    return (
      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={() => {
            setPerson({ firstName: "", lastName: "", birthDate: "", isAdult: false, email: "", phone: "" });
            setValues({});
            setGuardians(familyGuardians());
            setMessage(null);
            setOpen(true);
          }}
          className={btn + " self-start"}
        >
          {t("portal.addMember")}
        </button>
        {message && <p className="text-[14px] text-ink">{message}</p>}
      </div>
    );
  }
  const set = (p: Partial<typeof person>) => setPerson((x) => ({ ...x, ...p }));
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-lg bg-paper-2 p-3">
      <h3 className="text-[16px] font-semibold text-ink">{t("portal.addMember")}</h3>
      <p className="text-[13px] text-ink-secondary">{t("portal.addMemberHint")}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => set({ isAdult: false })} className={chip(!person.isAdult)}>
          {t("portal.addMemberChild")}
        </button>
        <button type="button" onClick={() => set({ isAdult: true })} className={chip(person.isAdult)}>
          {t("portal.addMemberAdult")}
        </button>
      </div>
      <input required placeholder={t("portal.firstName")} value={person.firstName} onChange={(e) => set({ firstName: e.target.value })} className={inputClass} />
      <input required placeholder={t("portal.lastName")} value={person.lastName} onChange={(e) => set({ lastName: e.target.value })} className={inputClass} />
      <label className="flex flex-col gap-1 text-[13px] text-ink-secondary">
        {t("portal.birthDate")}
        <input required type="date" value={person.birthDate} onChange={(e) => set({ birthDate: e.target.value })} className={inputClass} />
      </label>
      {person.isAdult && (
        <>
          <input required type="email" placeholder={t("portal.guardianEmail")} value={person.email} onChange={(e) => set({ email: e.target.value })} className={inputClass} />
          <input type="tel" placeholder={t("portal.guardianPhone")} value={person.phone} onChange={(e) => set({ phone: e.target.value })} className={inputClass} />
        </>
      )}
      {mine.map((f) => (
        <label key={f.key} className="flex flex-col gap-1 text-[13px] text-ink-secondary">
          <span>
            {f.label}
            {f.required && " *"}
          </span>
          <FieldInput field={{ ...f, options: optionsFor(f, person.isAdult) }} value={values[f.key] ?? ""} required={f.required && f.fieldType !== "boolean"} onChange={(v) => setValues((p) => ({ ...p, [f.key]: v }))} yesLabel={t("portal.yes")} />
        </label>
      ))}
      {!person.isAdult && (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-medium text-ink">{t("portal.guardians")}</p>
          {guardians.map((g, i) => {
            const setG = (p: Partial<Guardian>) => setGuardians((prev) => prev.map((x, j) => (j === i ? { ...x, ...p } : x)));
            return (
              <div key={i} className="flex flex-col gap-2 rounded-lg border border-mist bg-paper p-2">
                <input placeholder={t("portal.guardianName")} value={g.name ?? ""} onChange={(e) => setG({ name: e.target.value })} className={inputClass} />
                <input type="email" placeholder={t("portal.guardianEmail")} value={g.email} onChange={(e) => setG({ email: e.target.value })} className={inputClass} />
                <input type="tel" placeholder={t("portal.guardianPhone")} value={g.phone ?? ""} onChange={(e) => setG({ phone: e.target.value })} className={inputClass} />
                {guardians.length > 1 && (
                  <button type="button" onClick={() => setGuardians((prev) => prev.filter((_, j) => j !== i))} className="self-start text-[14px] text-red-600">
                    {t("portal.remove")}
                  </button>
                )}
              </div>
            );
          })}
          <button type="button" onClick={() => setGuardians((p) => [...p, { name: "", email: "", relationship: null, phone: "", receivesCommunications: true }])} className={btn + " self-start"}>
            {t("portal.addGuardian")}
          </button>
        </div>
      )}
      {message && <p className="text-[14px] text-red-600">{message}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={btnPrimary}>
          {t("portal.addMemberSubmit")}
        </button>
        <button type="button" onClick={() => setOpen(false)} disabled={busy} className={btn}>
          {t("portal.cancel")}
        </button>
      </div>
    </form>
  );
}

// Register (or renew a membership) for an open event: pick who, a category
// per person, the live price incl. the household discount, confirm.
function Available({ api, data, t, evName, onRegistered }: { api: string; data: Data; t: T; evName: (e: EventRef) => string; onRegistered: (message: string) => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [choice, setChoice] = useState<Record<string, { category?: string; oddil?: string }>>({});
  // Registration step (slice 5 #3): answers + "Údaje jsou aktuální" per person.
  const [answers, setAnswers] = useState<Record<string, Record<string, string>>>({});
  const [reviewed, setReviewed] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The answers the server refused, per person (marked on the fields).
  const [refused, setRefused] = useState<Record<string, string[]>>({});
  const memberOf = (id: string) => data.members.find((m) => m.id === id)!;
  const value = (m: Member, key: string) => m.profile.fields.find((f) => f.key === key)?.value || "";

  async function register(eventId: string) {
    setBusy(true);
    setError(null);
    const picks = picked.map((memberId) => ({ memberId, priceCategory: choice[memberId]?.category, oddil: choice[memberId]?.oddil, answers: answers[memberId], reviewed: reviewed[memberId] }));
    const res = await portalApiFetch(`${api}/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ eventId, picks, note }) }).catch(() => null);
    setBusy(false);
    if (res?.status === 400) {
      // Which answers were refused ("<memberId>.<key>"): missing, or filled with a value of the wrong format.
      const body = (await res.json().catch(() => ({}))) as { fields?: string[] };
      const byMember: Record<string, string[]> = {};
      for (const code of body.fields ?? []) {
        const at = code.indexOf(".");
        (byMember[code.slice(0, at)] ??= []).push(code.slice(at + 1));
      }
      setRefused(byMember);
      const ev = data.available.find((a) => a.id === eventId);
      const problems = (body.fields ?? []).map((code) => {
        const [memberId, key] = [code.slice(0, code.indexOf(".")), code.slice(code.indexOf(".") + 1)];
        if (key === "reviewed") return null;
        const f = ev?.steps[memberId]?.fields.find((x) => x.key === key);
        const filled = !!answers[memberId]?.[key]?.trim();
        return `${memberOf(memberId)?.name ?? ""}: ${f?.label ?? key} – ${t(filled ? "portal.stepInvalidValue" : "portal.stepMissingValue")}`;
      }).filter(Boolean);
      return setError(problems.length ? `${t("portal.stepCheck")} ${problems.join("; ")}` : t("portal.stepIncomplete"));
    }
    if (!res?.ok) return setError(t("portal.registerFailed"));
    // The parent already has this link: only the status (slice 4 #10).
    const { outcome } = await res.json().catch(() => ({ outcome: null }));
    setOpenId(null);
    setNote("");
    onRegistered(t(outcome === "accepted_sent" ? "portal.registeredSent" : outcome === "accepted" ? "portal.registeredAccepted" : "portal.registeredPending"));
  }

  return (
    <ul className="flex flex-col gap-3">
      {data.available.map((e) => {
        const pm = (id: string) => e.pricing.members.find((x) => x.id === id)!;
        // The category by the Oddíl answer (step answer, profile value, or the price block's choice) when the event says so.
        const derived = derivesCategory(e.pricing.rules) ? e.pricing.rules : null;
        const oddilOf = (id: string) => (derived ? answers[id]?.[derived.oddilFieldKey] || value(memberOf(id), derived.oddilFieldKey) || choice[id]?.oddil || "" : "");
        const catOf = (id: string) => (derived ? categoryFromAnswer(derived, oddilOf(id), pm(id)?.isAdult ?? false)?.key : (choice[id]?.category ?? pm(id)?.categories[0]?.key));
        const prices = previewPrices(
          { ...e.pricing, eventStart: new Date(e.pricing.eventStart) },
          picked.map((id) => ({ category: catOf(id), isAdult: pm(id)?.isAdult ?? false, isMember: pm(id)?.isMember ?? false }))
        );
        const total = prices.reduce<number>((s, p) => s + (p ?? 0), 0);
        const renew = e.kind === "membership" && data.members.some((m) => m.history.some((h) => h.kind === "membership"));
        // Every picked person's REQUIRED fields filled (an Ano/Ne box is always an answer, a required consent needs its
        // tick; optional and calculated ones may stay empty) and the "údaje aktuální" tick where needed.
        const stepDone = picked.every((id) => {
          const step = e.steps[id];
          const filled = (f: (typeof step.fields)[number]) => fieldProblem(f, answers[id]?.[f.key], true) === null;
          return !step || (step.fields.every(filled) && (!step.reviewTick || reviewed[id]));
        });
        return (
          <li key={e.id} className={eventCard + " flex flex-col gap-3"}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[16px] font-semibold text-ink">{evName(e)}</span>
              <span className="text-[13px] text-ink-secondary">{range(e)}</span>
            </div>
            {e.registrationDeadline && <span className="text-[13px] text-ink-secondary">{t("portal.deadline", { date: date(e.registrationDeadline) })}</span>}
            {e.location && <span className="text-[13px] text-ink-secondary">{t("portal.location", { place: e.location })}</span>}
            {e.info && <EventInfo text={e.info} t={t} />}
            {openId !== e.id ? (
              <button
                onClick={() => {
                  setOpenId(e.id);
                  setPicked(e.memberIds);
                  setChoice({});
                  setAnswers(Object.fromEntries(e.memberIds.map((id) => [id, Object.fromEntries((e.steps[id]?.fields ?? []).map((f) => [f.key, f.value]))])));
                  setReviewed({});
                  setError(null);
                }}
                className={btnPrimary}
              >
                {t(renew ? "portal.renew" : "portal.register")}
              </button>
            ) : (
              <div className="flex flex-col gap-3 rounded-lg bg-paper p-3">
                <p className="text-[13px] text-ink-secondary">{t("portal.reviewHint")}</p>
                {e.memberIds.map((id) => {
                  const m = memberOf(id);
                  const on = picked.includes(id);
                  return (
                    <div key={id} className="flex flex-col gap-2 rounded-lg border border-mist bg-paper p-2 text-[14px]">
                      <label className="flex items-start gap-2">
                        {e.memberIds.length > 1 && (
                          <input type="checkbox" className="mt-1" checked={on} onChange={() => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))} />
                        )}
                        <span className="flex flex-col">
                          <span className="text-ink">
                            {[value(m, "participant_first_name"), value(m, "participant_last_name")].join(" ").trim() || m.name} · {date(value(m, "datum_narozeni") || null)}
                          </span>
                          <span className="text-[13px] text-ink-secondary [overflow-wrap:anywhere]">
                            {t("portal.guardians")}: {m.profile.guardians.map((g) => g.email).join(", ") || "—"}
                          </span>
                        </span>
                      </label>
                      {on && (
                        <PersonPrice
                          categories={pm(id).categories}
                          category={catOf(id)}
                          derived={derived ? { show: derived.categoryShow ?? "readonly", askOddil: !e.steps[id]?.fields.some((f) => f.key === derived.oddilFieldKey) && !value(memberOf(id), derived.oddilFieldKey) } : undefined}
                          onCategory={(category) => setChoice((c) => ({ ...c, [id]: { ...c[id], category } }))}
                          oddil={e.pricing.oddil}
                          oddilValue={choice[id]?.oddil}
                          onOddil={(oddil) => setChoice((c) => ({ ...c, [id]: { ...c[id], oddil } }))}
                          price={prices[picked.indexOf(id)]}
                          t={t}
                        />
                      )}
                      {on && e.steps[id] && e.steps[id].fields.length > 0 && (
                        <RegistrationStep
                          step={e.steps[id]}
                          values={answers[id] ?? {}}
                          onChange={(key, v) => setAnswers((a) => ({ ...a, [id]: { ...a[id], [key]: v } }))}
                          reviewed={!!reviewed[id]}
                          onReviewed={(v) => setReviewed((r) => ({ ...r, [id]: v }))}
                          t={t}
                          refused={refused[id]}
                        />
                      )}
                    </div>
                  );
                })}
                {picked.length > 1 && <p className="text-[14px] font-medium text-ink">{t("portal.total", { price: String(total) })}</p>}
                <label className="text-[13px] text-ink-secondary">
                  {t("portal.note")}
                  <textarea value={note} onChange={(ev) => setNote(ev.target.value)} rows={3} maxLength={2000} className={inputClass + " mt-1"} />
                </label>
                {error && <p className="text-[14px] text-red-600">{error}</p>}
                {/* Why the button waits: the marked fields above. */}
                {!stepDone && picked.length > 0 && <p className="text-[13px] text-red-700">{t("portal.stepFixMarked")}</p>}
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => register(e.id)} disabled={busy || picked.length === 0 || !stepDone} className={btnPrimary}>
                    {t("portal.registerConfirm")}
                  </button>
                  <button onClick={() => setOpenId(null)} disabled={busy} className={btn}>
                    {t("portal.cancel")}
                  </button>
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// The event's required fields for one person (slice 5 #3): profile fields
// pre-filled (saved back to the profile by their rule), event questions empty,
// and "Údaje jsou aktuální" when detailed data came pre-filled.
function RegistrationStep({ step, values, onChange, reviewed, onReviewed, t, refused }: { step: Step; values: Record<string, string>; onChange: (key: string, v: string) => void; reviewed: boolean; onReviewed: (v: boolean) => void; t: T; refused?: string[] }) {
  const texts = { optional: t("portal.fieldOptional"), invalid: t("portal.fieldInvalid"), missing: t("portal.fieldMissing") };
  return (
    <div className="flex flex-col gap-2 border-t border-mist pt-2">
      <p className="text-[13px] font-medium text-ink">{t("portal.stepTitle")}</p>
      {step.fields.map((f) => {
        // Marked at once (the answers come pre-filled): a wrong format, an empty required answer, or one the server refused.
        const problem = fieldProblem(f, values[f.key], true) ?? (refused?.includes(f.key) ? (values[f.key]?.trim() ? "invalid" : "missing") : null);
        return (
          <FieldShell
            key={f.key}
            label={f.label}
            required={f.required !== false && f.fieldType !== "boolean" && f.fieldType !== "calculated"}
            hint={f.hint}
            problem={problem}
            texts={texts}
            extra={f.access === "approval" && <span className="ml-1.5 text-[11.5px]">({t("portal.needsApproval")})</span>}
          >
            <FieldInput field={f} value={values[f.key] ?? ""} required={f.required !== false && f.fieldType !== "boolean" && f.fieldType !== "consent" && f.fieldType !== "calculated"} onChange={(v) => onChange(f.key, v)} yesLabel={t("portal.yes")} calc={{ values, missingLabel: t("portal.calcMissing"), labelOf: (k) => step.fields.find((x) => x.key === k)?.label ?? k }} />
          </FieldShell>
        );
      })}
      {step.fields.some((f) => f.source === "profile") && <p className="text-[12px] text-ink-secondary">{t("portal.stepSavedToProfile")}</p>}
      {step.reviewTick && (
        <label className="flex items-start gap-2 text-[14px] text-ink">
          <input type="checkbox" className="mt-1" checked={reviewed} onChange={(e) => onReviewed(e.target.checked)} />
          {t("portal.stepReviewed")}
        </label>
      )}
    </div>
  );
}

// "Doplňte údaje" (2026-10-23): a two-step event's remaining fields after acceptance -- open while
// something is missing, folded ("Údaje doplněny") once everything is filled in.
function LaterDetails({ api, r, details, t, onChanged }: { api: string; r: Registration; details: { fields: StepField[]; missing: number }; t: T; onChanged: () => void }) {
  const [open, setOpen] = useState(details.missing > 0);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(details.fields.map((f) => [f.key, f.value])));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setMessage(null);
    const res = await portalApiFetch(`${api}/details`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ participantId: r.participantId, answers: values }) }).catch(() => null);
    setBusy(false);
    setMessage(t(res?.ok ? "portal.saved" : res?.status === 400 ? "portal.laterInvalid" : "portal.saveFailed"));
    if (res?.ok) {
      setOpen(false);
      onChanged();
    }
  }
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="self-start text-[13px] text-pine hover:underline">
        ✓ {t("portal.laterDone")}
      </button>
    );
  return (
    <div className="rounded-lg border border-amber-500/60 bg-amber-500/10 p-3">
      <p className="text-[14px] font-semibold text-ink">{t("portal.laterTitle")}</p>
      <p className="text-[13px] text-ink-secondary">{t("portal.laterHint")}</p>
      <RegistrationStep step={{ fields: details.fields, reviewTick: false }} values={values} onChange={(k, v) => setValues((x) => ({ ...x, [k]: v }))} reviewed onReviewed={() => {}} t={t} />
      {message && <p className="mt-2 text-[13px] text-ink">{message}</p>}
      <button type="button" onClick={save} disabled={busy} className={btnPrimary + " mt-2"}>
        {t("portal.save")}
      </button>
    </div>
  );
}

// One registration, its blocks in the event's card layout (src/lib/participant-layout.ts "portal").
export function RegistrationCard({ api, r, who, t, evName, onChanged }: { api: string; r: Registration; who: string | null; t: T; evName: (e: EventRef) => string; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [open, setOpen] = useState(r.state === "missing");

  async function cancel() {
    setBusy(true);
    setMessage(null);
    const res = await portalApiFetch(`${api}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ participantId: r.participantId }) }).catch(() => null);
    setBusy(false);
    setConfirmCancel(false);
    if (res?.ok) onChanged();
    else setMessage(t("portal.cancelFailed"));
  }

  async function resend() {
    setBusy(true);
    setMessage(null);
    const res = await portalApiFetch(`${api}/resend`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ participantId: r.participantId }) }).catch(() => null);
    setBusy(false);
    setMessage(t(res?.ok ? "portal.resendDone" : res?.status === 429 ? "portal.resendLimit" : "portal.resendFailed"));
    if (res?.ok) onChanged();
  }

  async function upload(typeId: string, file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMessage(null);
    const form = new FormData();
    form.set("participantId", r.participantId);
    form.set("docTypeId", typeId);
    form.set("file", file);
    const res = await portalApiFetch(`${api}/upload`, { method: "POST", body: form }).catch(() => null);
    setBusy(false);
    setMessage(t(res?.ok ? "portal.uploadDone" : res?.status === 400 ? "portal.uploadBadFile" : "portal.uploadFailed"));
    if (res?.ok) onChanged();
  }

  // "Stáhnout": the document created from its template for this registration, saved as a file.
  async function generate(typeId: string) {
    setBusy(true);
    const res = await portalApiFetch(`${api}/generate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ participantId: r.participantId, typeId }) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return alert(t("portal.docGenerateFailed"));
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `${r.documents.find((x) => x.typeId === typeId)?.name ?? "dokument"}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
    onChanged();
  }
  const fileLink = (f: DocFile, label: string) =>
    f &&
    (f.id ? (
      <a href={`${api}/${f.person ? "person-documents" : "documents"}/${f.id}`} className="text-ember underline">
        {label} {date(f.date)}
      </a>
    ) : (
      <span className="text-ink-secondary">
        {label} {date(f.date)}
      </span>
    ));

  const block = (s: CardSection, i: number) => {
    switch (s.kind) {
      case "event":
        return (
          <div key={i} className="flex flex-col gap-1 text-[13px] text-ink-secondary">
            <span>{range(r.event)}</span>
            {r.event.location && <span>{t("portal.location", { place: r.event.location })}</span>}
            {/* Event variables shown to parents (Pole → Proměnná akce → viditelné), e.g. "Sraz: 8:00". */}
            {r.event.variables?.map((v) => (
              <span key={v.label}>
                {v.label}: <span className="text-ink">{v.value}</span>
              </span>
            ))}
            {r.event.info && <EventInfo text={r.event.info} t={t} />}
            {r.note && <span>{t("portal.yourNote", { note: r.note })}</span>}
          </div>
        );
      case "status":
        return (
          <span key={i} className={"self-start rounded-full px-2.5 py-0.5 text-[13px] " + (r.status === "accepted" ? "bg-pine/15 text-pine" : "bg-ember/15 text-ember")}>
            {t(r.status === "accepted" ? "portal.statusAccepted" : "portal.statusPending")}
          </span>
        );
      case "category":
        // Shown at the top of the card (2026-10-27).
        return null;
      case "documents":
        return r.documents.length > 0 ? (
          <div key={i} className="flex flex-col gap-2 text-[14px]">
            <p className="font-medium text-ink">{t("portal.documents")}</p>
            {r.documents.map((d) => (
              <div key={d.typeId} className="flex flex-col gap-1 rounded-lg border border-mist p-2">
                <span className="text-ink">{d.name}</span>
                <span className="flex flex-wrap gap-x-3 gap-y-1 text-[13px]">
                  {/* Not sent yet (e.g. accepted without an e-mail): created from the template on download. */}
                  {!d.sent && d.canGenerate && !d.received && (
                    <button type="button" onClick={() => generate(d.typeId)} disabled={busy} className="text-ember underline disabled:opacity-50">
                      {busy ? t("portal.loading") : t("portal.docGenerate")}
                    </button>
                  )}
                  {fileLink(d.sent, t("portal.docSent"))}
                  {d.fromDetails && !d.received?.id ? (
                    <span className="text-pine">{t("portal.docFromDetails")}</span>
                  ) : (
                    fileLink(d.received, d.fromProfile ? (d.fromProfile.event ? t("portal.docFromProfileEvent", { event: d.fromProfile.event }) : t("portal.docFromProfile")) : t("portal.docReceived"))
                  )}
                  {d.review === "pending" && <span className="text-amber-700">{t("portal.docInReview")}</span>}
                  {d.review === "rejected" && <span className="text-red-700">{t("portal.docRejected", { note: d.reviewNote ?? "" })}</span>}
                  {!d.received && !d.review && <span className="text-amber-700">{t("portal.docMissing")}</span>}
                </span>
                {d.canUpload && (
                  // A filled accent button (slice 4 #2) -- the bare file input got lost on the card.
                  <label
                    className={
                      "mt-1 inline-flex cursor-pointer items-center gap-2 self-start rounded-lg bg-ember px-3.5 py-2 text-[14px] font-medium text-white hover:bg-ember-hover focus-within:ring-2 focus-within:ring-ember focus-within:ring-offset-2 " +
                      (busy ? "pointer-events-none opacity-50" : "")
                    }
                  >
                    <Upload size={16} aria-hidden="true" />
                    {t(d.received || d.review ? "portal.uploadAgain" : "portal.upload")}
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png"
                      disabled={busy}
                      onChange={(e) => {
                        upload(d.typeId, e.target.files?.[0]);
                        e.target.value = "";
                      }}
                      className="sr-only"
                    />
                  </label>
                )}
                {d.canUpload && <span className="text-[12px] text-ink-secondary">{t("portal.uploadHint")}</span>}
              </div>
            ))}
            {/* "Poslat znovu e-mailem" lives with the documents and only while one is missing
                (not received and not waiting for review) -- e.g. never when the profile covers them. */}
            {r.resend && r.documents.some((d) => !d.received && d.review !== "pending") && (
              <div className="flex flex-wrap items-center gap-2">
                <button onClick={resend} disabled={busy || r.resend.left === 0} className={btn}>
                  {t("portal.resend")}
                </button>
                <span className="text-[12.5px] text-ink-secondary">{r.resend.left === 0 ? t("portal.resendLimit") : t("portal.resendHint", { left: String(r.resend.left) })}</span>
              </div>
            )}
          </div>
        ) : null;
      case "resend":
        // Shown inside the documents block now (kept so older card layouts don't break).
        return null;
      case "payment":
        if (r.payment?.paid === true)
          return (
            <p key={i} className="flex items-center gap-2 text-[14px] text-ink">
              {t("portal.payment")}
              <span className="rounded-full bg-pine/15 px-2.5 py-0.5 text-[13px] text-pine">
                {r.payment.paidViaBank ? t("portal.bankPaid", { date: new Date(r.payment.paidViaBank).toLocaleDateString("cs-CZ") }) : t("portal.paid")}
              </span>
            </p>
          );
        return r.payment ? (
          <div key={i} className="flex flex-col gap-1 text-[14px]">
            <p className="font-medium text-ink">{t("portal.payment")}</p>
            {r.payment.paid === false && (
              <>
                <p className="self-start rounded-full bg-ember/15 px-2.5 py-0.5 text-[13px] text-ember">{t("portal.awaitingPayment")}</p>
                <p className="text-[12.5px] text-ink-secondary">{t("portal.paymentDelayNote")}</p>
              </>
            )}
            {r.payment.priceCzk != null && <p>{t("portal.price", { price: String(r.payment.priceCzk) })}</p>}
            {r.payment.account && <p>{t("portal.account", { account: r.payment.account })}</p>}
            {r.payment.variableSymbol && <p>{t("portal.vs", { vs: r.payment.variableSymbol })}</p>}
            {r.payment.qrDataUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- a generated data: URL, nothing to optimise
              <img src={r.payment.qrDataUrl} alt={t("portal.qrAlt")} className="mt-2 h-44 w-44 self-start rounded bg-white p-1" />
            )}
            {r.payment.paid === false && r.payment.bankCheck && <BankCheck api={api} participantId={r.participantId} t={t} onPaid={onChanged} />}
          </div>
        ) : null;
      case "fields":
        return s.items?.length ? (
          <div key={i} className="flex flex-col gap-1 text-[14px]">
            {s.title && <p className="font-medium text-ink">{s.title}</p>}
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
              {s.items.map((it) => (
                <div key={it.label} className="contents">
                  <dt className="text-ink-secondary">{it.label}</dt>
                  <dd className="text-ink [overflow-wrap:anywhere]">{it.value || "—"}</dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null;
    }
  };

  // Header (event, status) is fixed on top; everything else (payment, documents,
  // data, …) folds under "Podrobnosti" -- open while something is missing.
  const has = (k: CardSection["kind"]) => r.sections.some((x) => x.kind === k);
  const details = r.sections.filter((x) => x.kind !== "event" && x.kind !== "status" && x.kind !== "resend" && x.kind !== "category" && !x.top);
  const topLines = r.sections.filter((x) => x.top).flatMap((x) => (x.items ?? []).map((it) => it.value).filter((v) => v.trim()));
  const received = r.documents.filter((d) => d.received).length;
  const docsMissing = r.documents.some((d) => !d.received && d.review !== "pending");
  const docsInReview = r.documents.some((d) => d.review === "pending");

  return (
    <section className={eventCard + " flex flex-col gap-2"}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[16px] font-semibold leading-snug text-ink">{evName(r.event)}</h3>
          {who && <p className="text-[13px] text-ink-secondary">{who}</p>}
        </div>
      </div>
      {/* The state at first sight (2026-10-27): registration, documents, payment, details -- red = missing,
          orange = waiting for us, green = done. Documents only once accepted (they're asked for then). */}
      <div className="flex flex-wrap gap-1.5">
        {has("status") && <span className={pill(r.status === "accepted" ? "ok" : "wait")}>{t(r.status === "accepted" ? "portal.pillAccepted" : "portal.pillPending")}</span>}
        {r.status === "accepted" && r.documents.length > 0 && (
          <span className={pill(docsMissing ? "missing" : docsInReview ? "wait" : "ok")}>{t("portal.pillDocs", { done: String(received), total: String(r.documents.length) })}</span>
        )}
        {r.payment?.paid === false && <span className={pill("missing")}>{t("portal.awaitingPayment")}</span>}
        {r.payment?.paid === true && <span className={pill("ok")}>{t("portal.paid")}</span>}
        {r.details && <span className={pill(r.details.missing ? "missing" : "ok")}>{r.details.missing ? t("portal.pillDetailsMissing", { n: String(r.details.missing) }) : t("portal.pillDetailsDone")}</span>}
      </div>
      {has("event") && (
        <>
          <p className="text-[13px] text-ink-secondary">
            {range(r.event)}
            {r.event.location && ` · ${r.event.location}`}
          </p>
          {r.event.info && <EventInfo text={r.event.info} t={t} />}
        </>
      )}
      {topLines.map((line, i) => (
        <p key={i} className="whitespace-pre-line text-[13.5px] font-medium text-ink">
          {line}
        </p>
      ))}
      {/* At the top when the card layout (Nastavení akce -> Portál rodičů -> karta přihlášky) shows the category block. */}
      {has("category") && r.category && (
        <p className="text-[13px] text-ink">
          {t("portal.priceCategory")}: <span className="font-medium">{r.category}</span>
        </p>
      )}
      {details.length > 0 && (
        <div className="mt-1 border-t border-mist pt-2">
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-1.5 text-left text-[13px] font-medium text-ink">
            {t("portal.details")}
            <ChevronDown size={16} aria-hidden="true" className={"transition-transform " + (open ? "rotate-180" : "")} />
          </button>
          {open && (
            <div className="mt-3 flex flex-col gap-4">
              {details.map(block)}
              {r.note && <p className="text-[13px] text-ink-secondary">{t("portal.yourNote", { note: r.note })}</p>}
            </div>
          )}
        </div>
      )}
      {r.details && <LaterDetails api={api} r={r} details={r.details} t={t} onChanged={onChanged} />}
      {message && <p className="text-[13px] text-ink">{message}</p>}
      {/* Only a registration not yet accepted can be cancelled here; after that, the event's admin does it. */}
      {r.status === "pending" &&
        (confirmCancel ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-300 p-2 text-[13px]">
            <span className="text-ink">{t("portal.cancelConfirm")}</span>
            <button onClick={cancel} disabled={busy} className="rounded-lg bg-red-600 px-3 py-1.5 text-white disabled:opacity-50">
              {t("portal.cancelYes")}
            </button>
            <button onClick={() => setConfirmCancel(false)} className="text-ink-secondary hover:underline">
              {t("portal.cancelNo")}
            </button>
          </div>
        ) : (
          <button onClick={() => setConfirmCancel(true)} className="self-start text-[13px] text-red-600 hover:underline">
            {t("portal.cancelRegistration")}
          </button>
        ))}
    </section>
  );
}

// The event's info on a card, folded to ~3 lines with "Zobrazit více / méně" (slice 4 #4).
// "Zkontrolovat platbu": asks the bank on open, then every 10 s for 2 minutes while the page
// is visible (the QR is on screen); stops once paid. The answer is only paid / not paid.
function BankCheck({ api, participantId, t, onPaid }: { api: string; participantId: string; t: T; onPaid: () => void }) {
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const paidRef = useRef(onPaid);
  useEffect(() => {
    paidRef.current = onPaid;
  });

  const check = useCallback(async () => {
    if (document.hidden) return false;
    setBusy(true);
    const r = await portalApiFetch(`${api}/bank-check`, { method: "POST" }).then((res) => (res.ok ? res.json() : null)).catch(() => null);
    setBusy(false);
    setChecked(true);
    if (r?.payments?.[participantId]?.paid) {
      paidRef.current();
      return true;
    }
    return false;
  }, [api, participantId]);

  useEffect(() => {
    let stop = false;
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (stop || (await check()) || Date.now() - started > 120_000) return;
      timer = setTimeout(tick, 10_000);
    };
    tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [check]);

  return (
    <div className="mt-2 flex flex-col gap-1">
      <button type="button" onClick={check} disabled={busy} className="self-start rounded-lg border border-mist px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2 disabled:opacity-50">
        {t("portal.bankCheckButton")}
      </button>
      <p className="text-[12.5px] text-ink-secondary">{t("portal.bankCheckNote")}</p>
      {checked && !busy && <p className="text-[12.5px] text-ink-secondary">{t("portal.bankNotYet")}</p>}
    </div>
  );
}

function EventInfo({ text, t }: { text: string; t: T }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 220 || text.split("\n").length > 3;
  return (
    <div className="flex flex-col items-start gap-0.5">
      {/* Toggle above the text: it stays put, so a second click folds it straight back. */}
      {long && (
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="text-[13px] text-ember hover:underline">
          {t(open ? "portal.showLess" : "portal.showMore")}
        </button>
      )}
      {/* Folded by height: line-clamp doesn't work across markdown's block elements. */}
      <MarkdownText text={text} className={"text-[14px] text-ink [&_p]:my-1 [&>:first-child]:mt-0 " + (long && !open ? "max-h-[4.6em] overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)]" : "")} />
    </div>
  );
}
