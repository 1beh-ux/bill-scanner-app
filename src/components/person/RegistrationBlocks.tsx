"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { allows, type ViewConfig } from "@/lib/person-view";
import RegistrationDocuments from "@/components/person/RegistrationDocuments";
import HealthIncidents from "@/components/person/HealthIncidents";
import ProfileGroups, { type GField } from "@/components/person/ProfileGroups";
import HealthNotesBox, { useHealthNotes } from "@/components/health/HealthNotesBox";
import ParentQuestions from "@/components/health/ParentQuestions";
import MedPlansEditor from "@/components/health/MedPlansEditor";
import { AllergenList } from "@/components/kitchen/ui";
import { composeHref } from "@/lib/compose-handoff";
import Link from "next/link";

// What belongs to ONE registration (2026-11-30), shown in any context of the one person page that has a
// registration in view (the event / health page, or an event picked on the Lidé page): the registration card
// (status, acceptance, price category, documents), answers only this event asks, health notes, diet, the health
// diary (new records via the incident page with the situation templates and the silhouette), medicines from the
// form, the medicine plan, questions to parents. What shows = the view; who may = the event's modules.
type Core = {
  registrationStatus: "pending" | "accepted";
  portalNote?: string | null;
  customFieldValues: Record<string, string>;
  pricing: { category: string | null; categories: { key: string; label: string }[]; price: number | null; priceSent: number | null } | null;
  calculated?: Record<string, { value: string; kind: string; from: string }>;
  missing?: string[];
};
type LayoutField = { key: string; label: string; fieldType: string; options: unknown; kind: string; surfaces: string[]; profileSection?: string | null };
const box = "rounded-lg border border-mist bg-paper p-3";
const h2 = "mb-2 text-[12.5px] font-semibold uppercase tracking-wide text-ink-secondary";

// The cards come back one by one (children(cards)), so the page can place each in any of its 3 columns
// (2026-11-30); the data is loaded once.
export type Cards = Record<string, React.ReactNode>;
export default function RegistrationBlocks({ eventId, participantId, eventName, view, isAdmin, templateKeys, placedInSections = false, children }: { eventId: string; participantId: string; eventName?: string; view: ViewConfig; isAdmin: boolean; templateKeys: Set<string>; placedInSections?: boolean; children: (cards: Cards) => React.ReactNode }) {
  const { t } = useTranslations();
  const [core, setCore] = useState<Core | null>(null);
  const [fields, setFields] = useState<LayoutField[]>([]);
  const [modules, setModules] = useState<Record<string, boolean>>({});
  const [health, setHealth] = useState<{ customFieldValues: Record<string, string> | null; dietState?: { allergens: string[] } | null } | null>(null);
  const [planPrefill, setPlanPrefill] = useState<{ text: string; nonce: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const notes = useHealthNotes(eventId, modules.health ? participantId : null, "detail", 0);
  const loadCore = () => fetch(`/api/participants/${participantId}/core`).then((r) => (r.ok ? r.json() : null)).then((d) => d && setCore(d)).catch(() => {});
  useEffect(() => {
    loadCore();
    fetch(`/api/events/${eventId}/participant-layout`).then((r) => (r.ok ? r.json() : null)).then((d) => d && setFields(d.fields)).catch(() => {});
    fetch(`/api/events/${eventId}/modules/mine`).then((r) => (r.ok ? r.json() : {})).then(setModules).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, participantId]);
  useEffect(() => {
    if (!modules.health) return;
    fetch(`/api/participants/${participantId}`).then((r) => (r.ok ? r.json() : null)).then((d) => d && setHealth(d)).catch(() => {});
  }, [modules.health, participantId]);
  if (!core) return <>{children({})}</>;

  const participants = !!modules.participants || isAdmin;
  const healthOk = !!modules.health;
  const healthField = (k: string) => (fields.find((f) => f.key === k)?.surfaces ?? []).some((s) => s.startsWith("health"));
  // Questions only this event asks; with a section set (Pole) they sit in that section on the event's person page.
  const eventOnly: GField[] = fields.filter((f) => f.kind === "custom" && !templateKeys.has(f.key) && f.fieldType !== "image" && !(placedInSections && f.profileSection)).map((f) => ({ key: f.key, label: f.label, fieldType: f.fieldType, options: f.options, level: "basic" }));
  const medsNotes = health?.customFieldValues?.medsNotes ?? core.customFieldValues.medsNotes;
  const accepted = core.registrationStatus === "accepted";
  async function saveAnswers(draft: Record<string, string>) {
    const res = await fetch(`/api/participants/${participantId}/core`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ customFieldValues: { ...core!.customFieldValues, ...draft } }) }).catch(() => null);
    if (!res?.ok) setMessage(t("participantDetail.errorSaveFailed"));
    else await loadCore();
    return !!res?.ok;
  }
  // A block that needs a module the user lacks says so instead of an empty heading.
  const needs = (title: string, module: "health" | "participants") => (
    <section className={box}>
      <h2 className={h2}>{title}</h2>
      <p className="text-[13px] text-ink-secondary">{t(`person.needsModule.${module}`)}</p>
    </section>
  );

  const cards: Cards = {
    registration: (
      <>
        {message && <p className="mb-2 text-[13px] text-red-600">{message}</p>}

          <section className="rounded-lg border-2 border-ember bg-paper p-3">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-ink">{eventName ?? t("person.registration")}</h2>
              <Link
                href={composeHref(eventId, { mode: "acceptance", participantIds: [participantId], alreadyAccepted: accepted })}
                className={"rounded-full px-2.5 py-0.5 text-[12.5px] font-medium " + (accepted ? "bg-pine/15 text-pine hover:bg-pine/25" : "bg-ember/15 text-ember hover:bg-ember/25") + (allows(view, "accept") && participants ? "" : " pointer-events-none")}
              >
                {accepted ? t("participantsPage.statusAccepted") : t("participantsPage.statusPendingAction")}
              </Link>
            </div>
            {core.pricing && (
              <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px]">
                <span className="text-ink-secondary">{t("priceRules.category")}:</span>
                <select
                  value={core.pricing.category ?? ""}
                  disabled={!allows(view, "priceCategory") || !participants}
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
            {(core.missing?.length ?? 0) > 0 && <p className="mb-2 text-[13px] text-amber-700">{t("person.missingCount", { n: String(core.missing!.length) })}</p>}
            {core.portalNote && <p className="mb-2 rounded bg-paper-2 px-2 py-1 text-[13px] text-ink">{t("person.portalNote")}: {core.portalNote}</p>}
            {/* The documents always show; changing them is the "documents" function. */}
            {allows(view, "documents") && participants ? <RegistrationDocuments eventId={eventId} participantId={participantId} onError={setMessage} /> : <ReadOnlyDocs participantId={participantId} />}
          </section>
      </>
    ),
    healthNotes: healthOk ? (
      <section className={box}>
        <h2 className={h2}>{t("participantDetail.notesTitle")}</h2>
        <HealthNotesBox notes={notes} className="text-[14px] text-ink" />
      </section>
    ) : (
      needs(t("participantDetail.notesTitle"), "health")
    ),
    regDiet: healthOk ? (
      <section className={box}>
        <h2 className={h2}>{t("person.diet")}</h2>
        <AllergenList codes={health?.dietState?.allergens ?? []} empty={t("person.noAllergens")} />
      </section>
    ) : null,
    incidents: healthOk ? (
      <section className={box}>
        <HealthIncidents eventId={eventId} participantId={participantId} />
      </section>
    ) : (
      needs(t("incidentsPage.title"), "health")
    ),
    medsReported: healthOk ? (
      <section className={box + " flex flex-wrap items-center justify-between gap-2 text-[14px]"}>
        <p>
          <strong>{t("medPlansSection.reportedLabel")}:</strong> {medsNotes || "—"}
        </p>
        {medsNotes && allows(view, "medPlans") && (
          <button type="button" onClick={() => setPlanPrefill({ text: medsNotes, nonce: Date.now() })} className="text-[13px] text-ember hover:underline">
            {t("medPlansSection.convertToPlanButton")}
          </button>
        )}
      </section>
    ) : (
      needs(t("medPlansSection.reportedLabel"), "health")
    ),
    medPlans: healthOk ? (
      <section className={box}>
        <MedPlansEditor eventId={eventId} participantId={participantId} prefillNotes={planPrefill} />
      </section>
    ) : (
      needs(t("medPlansSection.title"), "health")
    ),
    parentQuestions: healthOk ? (
      <section className={box}>
        <ParentQuestions eventId={eventId} participantId={participantId} />
      </section>
    ) : (
      needs(t("participantDetail.parentQuestions"), "health")
    ),
    eventAnswers: eventOnly.length ? (
      <ProfileGroups
        fields={eventOnly}
        sections={[]}
        values={core.customFieldValues}
        calculated={core.calculated}
        used={null}
        needs={Object.fromEntries((core.missing ?? []).map((k) => [k, [eventName ?? t("person.thisEvent")]]))}
        hideUnused={false}
        hiddenFields={view.hiddenFields}
        hiddenGroups={[]}
        canEdit={(k) => allows(view, "editProfile") && (participants || (healthOk && healthField(k)))}
        onSave={saveAnswers}
        singleTitle={eventName ? t("person.eventOnlyTitleFor", { event: eventName }) : t("person.eventOnlyTitle")}
        t={t}
      />
    ) : null,
  };
  return <>{children(cards)}</>;
}

// The registration's documents without the actions (the "documents" function off): name and state.
function ReadOnlyDocs({ participantId }: { participantId: string }) {
  const { t } = useTranslations();
  const [docs, setDocs] = useState<{ docTypeId: string; name: string; received: boolean; fromProfile: unknown }[]>([]);
  useEffect(() => {
    fetch(`/api/participants/${participantId}/documents?byType=1`).then((r) => (r.ok ? r.json() : [])).then(setDocs).catch(() => {});
  }, [participantId]);
  if (!docs.length) return <p className="text-[13px] text-ink-secondary">{t("participantDetail.documentsEmpty")}</p>;
  return (
    <ul className="flex flex-col gap-1 text-[13.5px]">
      {docs.map((d) => (
        <li key={d.docTypeId} className="flex justify-between gap-2">
          <span>{d.name}</span>
          <span className={d.received || d.fromProfile ? "text-pine" : "text-amber-700"}>{d.received || d.fromProfile ? t("participantsPage.docReceived") : t("participantsPage.docMissing")}</span>
        </li>
      ))}
    </ul>
  );
}
