"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { useConfirm } from "@/components/ConfirmDialog";
import { composeHref } from "@/lib/compose-handoff";
import { allows, contextList, resolveView, showsBlock, type ViewContext, type ViewsSetting } from "@/lib/person-view";
import ProfileGroups, { type GField } from "@/components/person/ProfileGroups";
import ParticipantGuardians, { type EditGuardian } from "@/components/person/ParticipantGuardians";
import RegistrationDocuments from "@/components/person/RegistrationDocuments";
import HealthIncidents from "@/components/person/HealthIncidents";
import HealthNotesBox, { useHealthNotes } from "@/components/health/HealthNotesBox";
import ParentQuestions from "@/components/health/ParentQuestions";
import MedPlansEditor from "@/components/health/MedPlansEditor";
import SendSummaryModal from "@/components/health/SendSummaryModal";
import StatusUpdateButton from "@/components/mail/StatusUpdateButton";
import { AllergenList } from "@/components/kitchen/ui";
import { calculateAge } from "@/lib/age";
import type { CalcInfo } from "@/components/fields/CalcValue";

// The one person page in an event (2026-11-30, docs/person-view-engine-2026-11-30.md): the participant list's detail
// ("event") and the Zdraví detail ("health") are the same page in another context; what shows and what can be done
// comes from the engine (organization settings ← this event's override). The parts are the existing ones: the
// documents, guardians, health notes, questions to parents, medicine plans and the health diary (a new record opens
// the incident page with the situation templates and the silhouette).
type Core = {
  id: string;
  childId?: string | null;
  name: string;
  firstName: string | null;
  lastName: string | null;
  groupName: string | null;
  dateOfBirth: string | null;
  registrationStatus: "pending" | "accepted";
  isAdult: boolean;
  portalNote?: string | null;
  customFieldValues: Record<string, string>;
  guardians: { id: string; name: string | null; email: string; relationship: string | null; phone: string | null; receivesCommunications: boolean; extra?: Record<string, string> | null }[];
  pricing: { category: string | null; categories: { key: string; label: string }[]; price: number | null; priceSent: number | null } | null;
  confirmedMembership: { key: string; year: number } | null;
  calculated?: Record<string, CalcInfo & { value: string }>;
  missing?: string[];
};
type LayoutField = { key: string; label: string; fieldType: string; options: unknown; kind: string; surfaces: string[] };
type Meta = { templates: (GField & { audience: string })[]; sections: { key: string; label: string }[]; orgViews: ViewsSetting; eventViews: ViewsSetting; isAdmin: boolean };
type Health = { customFieldValues: Record<string, string> | null; dietState?: { status: string; allergens: string[]; dietFlags: string[] } | null };

const box = "rounded-lg border border-mist bg-paper p-3";
const h2 = "mb-2 text-[12.5px] font-semibold uppercase tracking-wide text-ink-secondary";
const btn = "inline-flex h-9 items-center gap-1.5 rounded-lg border border-mist bg-paper px-3 text-[13px] text-ink hover:bg-paper-2 disabled:opacity-50";
const btnPrimary = "inline-flex h-9 items-center gap-1.5 rounded-lg border border-ember bg-ember px-3 text-[13px] font-medium text-white hover:bg-ember-hover disabled:opacity-50";
const BUILTINS = ["participant_first_name", "participant_last_name", "datum_narozeni"];

export default function PersonEventPage({ eventId, participantId, context }: { eventId: string; participantId: string; context: "event" | "health" }) {
  const { t, role } = useTranslations();
  const router = useRouter();
  const params = useSearchParams();
  const confirm = useConfirm();
  const [core, setCore] = useState<Core | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [fields, setFields] = useState<LayoutField[]>([]);
  const [modules, setModules] = useState<Record<string, boolean>>({});
  const [health, setHealth] = useState<Health | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [adjacent, setAdjacent] = useState<{ prev: string | null; next: string | null }>({ prev: null, next: null });
  const [planPrefill, setPlanPrefill] = useState<{ text: string; nonce: number } | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const notes = useHealthNotes(eventId, participantId, "detail", 0);

  const loadCore = () =>
    fetch(`/api/participants/${participantId}/core`)
      .then(async (r) => (r.ok ? setCore(await r.json()) : setNotFound(true)))
      .catch(() => setNotFound(true));
  useEffect(() => {
    loadCore();
    fetch(`/api/person-view?eventId=${eventId}`).then((r) => (r.ok ? r.json() : null)).then((d) => d && setMeta(d)).catch(() => {});
    fetch(`/api/events/${eventId}/participant-layout`).then((r) => (r.ok ? r.json() : null)).then((d) => d && setFields(d.fields)).catch(() => {});
    fetch(`/api/events/${eventId}/modules/mine`).then((r) => (r.ok ? r.json() : {})).then(setModules).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, participantId]);
  useEffect(() => {
    if (!modules.health) return;
    fetch(`/api/participants/${participantId}`).then((r) => (r.ok ? r.json() : null)).then((d) => d && setHealth(d)).catch(() => {});
  }, [modules.health, participantId]);
  // Previous / next as the list last showed them (each list keeps its own order).
  useEffect(() => {
    const key = context === "health" ? `healthOrder:${eventId}` : `participantOrder:${eventId}`;
    const place = (ids: string[]) => {
      const i = ids.indexOf(participantId);
      setAdjacent({ prev: i > 0 ? ids[i - 1] : null, next: i >= 0 && i < ids.length - 1 ? ids[i + 1] : null });
    };
    let stored: unknown = [];
    try {
      stored = JSON.parse(sessionStorage.getItem(key) ?? "[]");
    } catch {}
    if (Array.isArray(stored) && stored.includes(participantId)) return place(stored as string[]);
    fetch(`/api/events/${eventId}/participants`).then((r) => (r.ok ? r.json() : [])).then((rows: { id: string }[]) => place(rows.map((r) => r.id))).catch(() => {});
  }, [eventId, participantId, context]);

  // The context: the page's own, or an own view picked in the URL (?pohled=custom:…).
  const picked = params.get("pohled");
  const ctxId: ViewContext = picked && picked.startsWith("custom:") ? (picked as ViewContext) : context;
  const view = useMemo(() => resolveView(ctxId, meta?.orgViews ?? {}, meta?.eventViews ?? {}), [ctxId, meta]);
  const contexts = contextList(meta?.orgViews ?? {}, meta?.eventViews ?? {}).filter((c) => c.id !== "org");

  if (notFound) return <div className="p-8 text-[14px] text-ink-secondary">{t("participantDetail.notFound")}</div>;
  if (!core || !meta) return <div className="p-8 text-[14px] text-ink-secondary">{t("common.loading")}</div>;

  const isAdmin = role === "admin";
  const participantsAccess = !!modules.participants;
  const healthAccess = !!modules.health;
  const listHref = context === "health" ? `/events/${eventId}/health` : `/events/${eventId}/participants`;
  const selfHref = (pid: string) => (context === "health" ? `/events/${eventId}/health/participants/${pid}` : `/events/${eventId}/participants/${pid}`);
  const used = new Set(fields.map((f) => f.key));
  const fieldOf = new Map(fields.map((f) => [f.key, f]));
  const templateKeys = new Set(meta.templates.map((f) => f.key));
  const healthField = (k: string) => (fieldOf.get(k)?.surfaces ?? []).some((s) => s.startsWith("health"));
  // Editing: Účastníci for the fields this event uses, admins for the rest; Zdraví its health fields.
  const canEdit = (k: string) => allows(view, "editProfile") && (isAdmin || (used.has(k) && (participantsAccess || (healthAccess && healthField(k)))));
  const builtins: GField[] = BUILTINS.map((k) => ({
    key: k,
    label: k === "datum_narozeni" ? t("participantsPage.dobLabel") : t(k === "participant_first_name" ? "participantsPage.firstNameLabel" : "participantsPage.lastNameLabel"),
    fieldType: k === "datum_narozeni" ? "date" : "text",
    options: null,
    builtin: true,
  }));
  const appliesTo = (a: string) => a === "both" || (a === "adults") === core.isAdult;
  const profileFields: GField[] = [...builtins, ...meta.templates.filter((f) => appliesTo(f.audience) || !!core.customFieldValues[f.key])];
  // Answers only this event asks (no organization field behind them).
  const eventOnly: GField[] = fields.filter((f) => f.kind === "custom" && !templateKeys.has(f.key) && f.fieldType !== "image").map((f) => ({ key: f.key, label: f.label, fieldType: f.fieldType, options: f.options, level: "basic" }));
  const values: Record<string, string> = {
    ...core.customFieldValues,
    participant_first_name: core.firstName ?? "",
    participant_last_name: core.lastName ?? (core.firstName ? "" : core.name),
    datum_narozeni: core.dateOfBirth ? core.dateOfBirth.slice(0, 10) : "",
  };
  const needs = Object.fromEntries((core.missing ?? []).map((k) => [k, [t("person.thisEvent")]]));

  async function saveValues(draft: Record<string, string>) {
    const { participant_first_name: first, participant_last_name: last, datum_narozeni: dob, ...rest } = draft;
    const res = await fetch(`/api/participants/${participantId}/core`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(first !== undefined && { firstName: first.trim() }),
        ...(last !== undefined && { lastName: last.trim() }),
        ...(dob !== undefined && { dateOfBirth: dob || null }),
        customFieldValues: { ...core!.customFieldValues, ...rest },
      }),
    }).catch(() => null);
    if (!res?.ok) {
      setMessage(t("participantDetail.errorSaveFailed"));
      return false;
    }
    setMessage(null);
    await loadCore();
    return true;
  }
  async function removeRegistration() {
    if (!(await confirm({ message: t("participantDetail.confirmDeleteParticipant", { name: core!.name }), danger: true }))) return;
    const res = await fetch(`/api/participants/${participantId}/core`, { method: "DELETE" });
    if (res.ok) router.push(listHref);
  }
  const guardians: EditGuardian[] = core.guardians.map((g) => ({ id: g.id, name: g.name ?? "", email: g.email, relationship: g.relationship ?? "", phone: g.phone ?? "", receivesCommunications: g.receivesCommunications, extra: g.extra ?? {} }));
  const accepted = core.registrationStatus === "accepted";
  const medsNotes = health?.customFieldValues?.medsNotes ?? core.customFieldValues.medsNotes;
  const age = core.dateOfBirth ? calculateAge(core.dateOfBirth) : null;

  return (
    <div className="mx-auto max-w-6xl p-4 md:p-8">
      <div className="flex items-center justify-between gap-2">
        <Link href={listHref} className="text-[13px] text-ink-secondary hover:text-ink">
          ← {t(context === "health" ? "healthPage.title" : "participantsPage.centralTitle")}
        </Link>
        <div className="flex items-center gap-1">
          {(["prev", "next"] as const).map((dir) => (
            <button key={dir} type="button" onClick={() => adjacent[dir] && router.push(selfHref(adjacent[dir]!))} disabled={!adjacent[dir]} aria-label={t(`participantDetail.${dir}`)} title={t(`participantDetail.${dir}`)} className="rounded-lg border border-mist p-1.5 text-ink-secondary hover:bg-paper-2 disabled:opacity-40">
              {dir === "prev" ? <ChevronLeft size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
            </button>
          ))}
        </div>
      </div>

      {/* Header (the design): name, a few facts, the actions. */}
      <div className="mb-4 mt-2 flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-baseline gap-2">
            <h1 className="text-[24px] font-semibold text-ink">{[core.firstName, core.lastName].filter(Boolean).join(" ") || core.name}</h1>
            <span className="text-[14px] text-ink-secondary">
              {age != null && t("person.ageYears", { n: String(age) })}
              {core.isAdult ? ` · ${t("person.adult")}` : ` · ${t("person.child")}`}
              {core.groupName && ` · ${core.groupName}`}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Link
              href={composeHref(eventId, { mode: "acceptance", participantIds: [participantId], alreadyAccepted: accepted })}
              className={"rounded-full px-2.5 py-0.5 text-[12.5px] font-medium " + (accepted ? "bg-pine/15 text-pine hover:bg-pine/25" : "bg-ember/15 text-ember hover:bg-ember/25")}
            >
              {accepted ? t("participantsPage.statusAccepted") : t("participantsPage.statusPendingAction")}
            </Link>
            {core.confirmedMembership && <span className="rounded-full bg-pine/15 px-2.5 py-0.5 text-[12.5px] font-medium text-pine">{t("person.memberYear", { year: String(core.confirmedMembership.year) })}</span>}
            {(core.missing?.length ?? 0) > 0 && <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[12.5px] font-medium text-amber-800">{t("person.missingCount", { n: String(core.missing!.length) })}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {core.childId && isAdmin && (
            <Link href={`/children/${core.childId}?akce=${participantId}`} className={btn}>
              {t("person.openPerson")}
            </Link>
          )}
          {core.childId && isAdmin && allows(view, "portalPreview") && (
            <Link href={`/children/nahled/${core.childId}`} className={btn}>
              {t("portalPreview.open")}
            </Link>
          )}
          {modules.mail && view.base === "event" && <StatusUpdateButton eventId={eventId} participantId={participantId} className={btn} />}
          {healthAccess && allows(view, "incidents") && (
            <button type="button" onClick={() => router.push(`/events/${eventId}/health/participants/${participantId}/incident`)} className={btnPrimary}>
              + {t("incidentsPage.addButton")}
            </button>
          )}
          {healthAccess && allows(view, "sendSummary") && (
            <button type="button" onClick={() => setSummaryOpen(true)} className={btn}>
              {t("person.sendSummary")}
            </button>
          )}
        </div>
      </div>

      {/* The contexts: the same person, another view (event detail, health, own views). */}
      <nav aria-label={t("person.context")} className="mb-4 flex flex-wrap gap-1 border-b border-mist">
        {contexts
          .filter((c) => c.id !== "health" || healthAccess)
          .map((c) => {
            const href = c.id === "event" ? `/events/${eventId}/participants/${participantId}` : c.id === "health" ? `/events/${eventId}/health/participants/${participantId}` : `${selfHref(participantId)}?pohled=${encodeURIComponent(c.id)}`;
            const active = c.id === ctxId;
            return (
              <Link key={c.id} href={href} className={"-mb-px border-b-2 px-3 py-2 text-[13px] " + (active ? "border-ember font-semibold text-ink" : "border-transparent text-ink-secondary hover:text-ink")}>
                {c.label ?? t(`person.ctx.${c.id}`)}
              </Link>
            );
          })}
      </nav>
      {!core.childId && (
        <p className="mb-4 rounded-lg border border-amber-500/60 bg-amber-500/10 px-3 py-2 text-[13px] text-ink">
          {t("person.notInPeople")}{" "}
          {isAdmin && (
            <Link href={`/events/${eventId}/participants`} className="text-ember hover:underline">
              {t("person.linkToPeople")}
            </Link>
          )}
        </p>
      )}
      {message && <p className="mb-3 text-[13px] text-red-600">{message}</p>}

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          {healthAccess && showsBlock(view, "healthNotes") && (
            <section className={box}>
              <h2 className={h2}>{t("participantDetail.notesTitle")}</h2>
              <HealthNotesBox notes={notes} className="text-[14px] text-ink" />
            </section>
          )}
          {healthAccess && showsBlock(view, "diet") && health?.dietState && (
            <section className={box}>
              <h2 className={h2}>{t("person.diet")}</h2>
              <AllergenList codes={health.dietState.allergens} empty={t("person.noAllergens")} />
            </section>
          )}
          {healthAccess && showsBlock(view, "incidents") && (
            <section className={box}>
              <HealthIncidents eventId={eventId} participantId={participantId} />
            </section>
          )}
          {healthAccess && showsBlock(view, "medsReported") && medsNotes && (
            <section className={box + " flex flex-wrap items-center justify-between gap-2 text-[14px]"}>
              <p>
                <strong>{t("medPlansSection.reportedLabel")}:</strong> {medsNotes}
              </p>
              {allows(view, "medPlans") && (
                <button type="button" onClick={() => setPlanPrefill({ text: medsNotes, nonce: Date.now() })} className="text-[13px] text-ember hover:underline">
                  {t("medPlansSection.convertToPlanButton")}
                </button>
              )}
            </section>
          )}
          {healthAccess && showsBlock(view, "medPlans") && (
            <section className={box}>
              <MedPlansEditor eventId={eventId} participantId={participantId} prefillNotes={planPrefill} />
            </section>
          )}
          {healthAccess && showsBlock(view, "parentQuestions") && (
            <section className={box}>
              <ParentQuestions eventId={eventId} participantId={participantId} />
            </section>
          )}
          {showsBlock(view, "groups") && (
            <ProfileGroups
              fields={profileFields}
              sections={meta.sections}
              values={values}
              calculated={core.calculated}
              used={used}
              needs={needs}
              hideUnused={!showsBlock(view, "unused")}
              hiddenFields={view.hiddenFields}
              hiddenGroups={view.hiddenBlocks.filter((b) => b.startsWith("group:"))}
              canEdit={(k) => (BUILTINS.includes(k) ? allows(view, "editProfile") && (participantsAccess || isAdmin) : canEdit(k))}
              onSave={saveValues}
              t={t}
            />
          )}
          {showsBlock(view, "eventAnswers") && eventOnly.length > 0 && (
            <ProfileGroups
              fields={eventOnly}
              sections={[]}
              values={values}
              calculated={core.calculated}
              used={null}
              needs={needs}
              hideUnused={false}
              hiddenFields={view.hiddenFields}
              hiddenGroups={[]}
              canEdit={(k) => allows(view, "editProfile") && (participantsAccess || isAdmin || (healthAccess && healthField(k)))}
              onSave={saveValues}
              singleTitle={t("person.eventOnlyTitle")}
              t={t}
            />
          )}
        </div>

        <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-4">
          {showsBlock(view, "registration") && (
            <section className="rounded-lg border-2 border-ember bg-paper p-3">
              <h2 className="mb-2 text-[15px] font-semibold text-ink">{t("person.registration")}</h2>
              {core.pricing && (
                <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px]">
                  <span className="text-ink-secondary">{t("priceRules.category")}:</span>
                  <select
                    value={core.pricing.category ?? ""}
                    disabled={!allows(view, "priceCategory") || !participantsAccess}
                    onChange={async (e) => {
                      const res = await fetch(`/api/participants/${participantId}/core`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ priceCategory: e.target.value || null }) });
                      if (res.ok) loadCore();
                    }}
                    className="rounded-lg border border-mist bg-paper-2 px-2 py-1 text-[13px]"
                  >
                    <option value="">{t("priceRules.categoryDefault")}</option>
                    {core.pricing.categories.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <span className="font-medium">{core.pricing.price != null ? `${core.pricing.price} Kč` : "—"}</span>
                  {core.pricing.priceSent != null && core.pricing.priceSent !== core.pricing.price && <span className="text-amber-700">{t("priceRules.changedAfterSend", { old: String(core.pricing.priceSent), new: String(core.pricing.price ?? "—") })}</span>}
                </div>
              )}
              {core.portalNote && <p className="mb-2 rounded bg-paper-2 px-2 py-1 text-[13px] text-ink">{t("person.portalNote")}: {core.portalNote}</p>}
              {allows(view, "documents") ? <RegistrationDocuments eventId={eventId} participantId={participantId} onError={setMessage} /> : null}
            </section>
          )}
          {showsBlock(view, "guardians") && (
            <section className={box}>
              <h2 className={h2}>{t(core.isAdult ? "person.ownContactTitle" : "participantDetail.guardiansTitle")}</h2>
              <ParticipantGuardians participantId={participantId} isAdult={core.isAdult} initial={guardians} editable={allows(view, "editGuardians") && (participantsAccess || healthAccess)} />
            </section>
          )}
          {participantsAccess && allows(view, "deleteRegistration") && (
            <button type="button" onClick={removeRegistration} className="self-start text-[13px] text-red-600 hover:underline">
              {t("person.deleteRegistration")}
            </button>
          )}
        </aside>
      </div>

      {summaryOpen && <SendSummaryModal participantId={participantId} onClose={() => setSummaryOpen(false)} onSent={() => {}} />}
    </div>
  );
}
