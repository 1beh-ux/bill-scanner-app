"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "@/lib/i18n";
import { useConfirm } from "@/components/ConfirmDialog";
import { allows, type ViewConfig } from "@/lib/person-view";
import PendingChanges, { type PendingChange } from "@/components/children/PendingChanges";
import PersonDocuments from "@/components/children/PersonDocuments";
import FamilyCard from "@/components/person/FamilyCard";
import AdultFoodCard from "@/components/adults/AdultFoodCard";
import GuardianExtraInputs, { useGuardianFields } from "@/components/registration/GuardianExtraInputs";
import type { PersonDeletePreview } from "@/lib/person-delete";

// What belongs to the PERSON (2026-11-30, moved from the Lidé profile so every context of the one person page can
// show it): changes from parents, the person's guardians / own contact (Lidé's), permanent documents, an adult's
// food, all their events, the e-mails sent, and "Smazat osobu". Organization admins (the data is Lidé's).
// guardians=false: the page shows the registration's guardians instead (an event context).
type Guardian = { name: string; email: string; relationship: string; phone: string; receivesCommunications: boolean; extra?: Record<string, string> };
type Person = {
  id: string;
  name: string;
  isAdult: boolean;
  family: { id: string; name: string } | null;
  allergens: string[];
  dietFlags: string[];
  dietNote: string | null;
  guardians: { name: string | null; email: string; relationship: string | null; phone: string | null; receivesCommunications: boolean; extra?: Record<string, string> | null }[];
  participants: { id: string; registrationStatus: "pending" | "accepted"; portalNote: string | null; category: string | null; event: { id: string; name: string; startDate: string; status: string; kind: string; membershipYear: number | null; registrationConnected: boolean } }[];
  pendingChanges: PendingChange[];
  emailLogs: { id: string; email: string; status: "sent" | "failed"; errorMessage: string | null; sentAt: string }[];
};
const inputClass = "w-full rounded-lg border border-mist bg-paper-2 px-3 py-2 text-[14px] text-ink focus:outline-none focus:ring-1 focus:ring-ember";
const btn = "rounded-lg border border-mist px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2 disabled:opacity-50";
const sectionTitle = "mb-2 text-[13px] font-semibold uppercase tracking-wide text-ink-secondary";
const date = (d: string | null) => (d ? new Date(d).toLocaleDateString("cs-CZ", { timeZone: "UTC" }) : "—");

// The cards come back one by one (children(cards)) so the page places each in its columns (2026-11-30).
export default function PersonBlocks({ childId, view, guardians: showGuardians = true, onChanged, children }: { childId: string; view: ViewConfig; guardians?: boolean; onChanged?: () => void; children: (cards: Record<string, React.ReactNode>) => React.ReactNode }) {
  const { t } = useTranslations();
  const router = useRouter();
  const confirm = useConfirm();
  const guardianFields = useGuardianFields();
  const [data, setData] = useState<Person | null>(null);
  const [guardians, setGuardians] = useState<Guardian[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [deletePreview, setDeletePreview] = useState<PersonDeletePreview | null>(null);
  async function load() {
    const res = await fetch(`/api/children/${childId}`);
    if (!res.ok) return;
    const d: Person = await res.json();
    setData(d);
    setGuardians(d.guardians.map((g) => ({ name: g.name ?? "", email: g.email, relationship: g.relationship ?? "", phone: g.phone ?? "", receivesCommunications: g.receivesCommunications, extra: g.extra ?? {} })));
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [childId]);
  if (!data) return <>{children({})}</>;
  const reload = () => (load(), onChanged?.());
  async function saveGuardians() {
    setSaving(true);
    const res = await fetch(`/api/children/${childId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "guardians", guardians: guardians.filter((g) => g.email.trim()) }) });
    setSaving(false);
    setMessage(res.ok ? t("childProfile.saved") : t("childProfile.guardiansInvalid"));
    if (res.ok) reload();
  }
  const canGuardians = allows(view, "editGuardians");

  const cards: Record<string, React.ReactNode> = {
    changes: (
      <>
        {message && <p className="mb-2 text-[13px] text-ink">{message}</p>}
        <PendingChanges changes={data.pendingChanges} onDecided={reload} />
      </>
    ),
    ...(showGuardians && { guardians: (
        <section className="flex flex-col gap-2">
          <h2 className={sectionTitle}>{t(data.isAdult ? "person.ownContactTitle" : "participantDetail.guardiansTitle")}</h2>
          {guardians.map((g, i) => {
            const patch = (p: Partial<Guardian>) => setGuardians((prev) => prev.map((x, j) => (j === i ? { ...x, ...p } : x)));
            if (!canGuardians)
              return (
                <div key={i} className="rounded-lg border border-mist/70 px-2 py-1.5 text-[13.5px]">
                  <strong>{data.isAdult && i === 0 ? t("person.ownContactTitle") : g.name || g.email}</strong>
                  {g.relationship && <span className="text-ink-secondary"> · {g.relationship}</span>}
                  <div className="text-ink-secondary">
                    {g.email} {g.phone && `· ${g.phone}`}
                  </div>
                </div>
              );
            if (data.isAdult && i === 0)
              return (
                <div key={i} className="flex flex-col gap-2 rounded-lg border border-mist p-2">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input type="email" placeholder={t("participantDetail.guardianEmailLabel")} value={g.email} onChange={(e) => patch({ email: e.target.value, name: g.name || data.name })} className={inputClass} />
                    <input type="tel" placeholder={t("participantDetail.guardianPhoneLabel")} value={g.phone} onChange={(e) => patch({ phone: e.target.value, name: g.name || data.name })} className={inputClass} />
                    <GuardianExtraInputs fields={guardianFields} value={g.extra} onChange={(extra) => patch({ extra })} yesLabel={t("portal.yes")} compact />
                  </div>
                  <label className="flex items-center gap-2 text-[13px] text-ink">
                    <input type="checkbox" checked={g.receivesCommunications} onChange={(e) => patch({ receivesCommunications: e.target.checked })} />
                    {t("participantDetail.guardianReceivesLabel")}
                  </label>
                </div>
              );
            return (
              <Fragment key={i}>
                {data.isAdult && i === 1 && <h3 className="mt-2 text-[13px] font-semibold text-ink-secondary">{t("person.adultGuardiansTitle")}</h3>}
                <div className="flex flex-col gap-2 rounded-lg border border-mist p-2">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input placeholder={t("common.name")} value={g.name} onChange={(e) => patch({ name: e.target.value })} className={inputClass} />
                    <input type="email" placeholder={t("participantDetail.guardianEmailLabel")} value={g.email} onChange={(e) => patch({ email: e.target.value })} className={inputClass} />
                    <input placeholder={t("participantDetail.guardianRelationshipLabel")} value={g.relationship} onChange={(e) => patch({ relationship: e.target.value })} className={inputClass} />
                    <input type="tel" placeholder={t("participantDetail.guardianPhoneLabel")} value={g.phone} onChange={(e) => patch({ phone: e.target.value })} className={inputClass} />
                    <GuardianExtraInputs fields={guardianFields} value={g.extra} onChange={(extra) => patch({ extra })} yesLabel={t("portal.yes")} compact />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-[13px] text-ink">
                      <input type="checkbox" checked={g.receivesCommunications} onChange={(e) => patch({ receivesCommunications: e.target.checked })} />
                      {t("participantDetail.guardianReceivesLabel")}
                    </label>
                    <button type="button" onClick={() => setGuardians((prev) => prev.filter((_, j) => j !== i))} className="text-[13px] text-red-600 hover:underline">
                      {t("common.delete")}
                    </button>
                  </div>
                </div>
              </Fragment>
            );
          })}
          {canGuardians && (
            <>
              <div className="flex gap-2">
                <button type="button" onClick={() => setGuardians((prev) => [...prev, { name: data.isAdult && prev.length === 0 ? data.name : "", email: "", relationship: "", phone: "", receivesCommunications: true }])} className={btn}>
                  {t(data.isAdult && guardians.length === 0 ? "person.addOwnContact" : "participantDetail.addGuardianButton")}
                </button>
                <button type="button" onClick={saveGuardians} disabled={saving} className={btn}>
                  {t("childProfile.saveGuardians")}
                </button>
              </div>
              <p className="text-[11.5px] text-ink-secondary">{t(data.isAdult ? "person.ownContactHint" : "childProfile.guardiansHint")}</p>
            </>
          )}
        </section>
      ) }),
    personDocuments: <PersonDocuments childId={childId} />,
    family: <FamilyCard childId={childId} name={data.name} familyId={data.family?.id ?? null} editable={allows(view, "editFamily")} onChanged={reload} />,
    personDiet: data.isAdult ? <AdultFoodCard key={data.id} childId={childId} initial={{ allergens: data.allergens ?? [], dietFlags: data.dietFlags ?? [], dietNote: data.dietNote }} /> : null,
    allEvents: (
        <section>
          <h2 className={sectionTitle}>{t("children.colEvents")}</h2>
          {data.participants.length === 0 && <p className="text-[13px] text-ink-secondary">{t("person.noEvents")}</p>}
          <ul className="flex flex-col gap-1.5">
            {data.participants.map((p) => (
              <li key={p.id} className="rounded-lg border border-mist px-3 py-2 text-[13px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/events/${p.event.id}/participants/${p.id}`} className="text-ink underline hover:text-ember">
                    {p.event.kind === "membership" ? t("children.membershipChip", { year: String(p.event.membershipYear ?? "?") }) : p.event.name}
                  </Link>
                  <span className="flex flex-wrap gap-1.5 text-[12px] text-ink-secondary">
                    <span>{date(p.event.startDate)}</span>
                    <span className={"rounded px-1.5 " + (p.registrationStatus === "accepted" ? "bg-pine-bg text-pine" : "bg-ember/15 text-ink")}>
                      {p.registrationStatus === "accepted" ? t("participantsPage.statusAccepted") : t("children.pending")}
                    </span>
                    {p.event.registrationConnected && p.event.status === "active" && <span className="rounded bg-paper-2 px-1.5">{t("childProfile.syncedEvent")}</span>}
                  </span>
                </div>
                {p.category && <p className="mt-1 text-[12.5px] text-ink">{t("portal.priceCategory")}: {p.category}</p>}
                {p.portalNote && <p className="mt-1 text-[12.5px] text-ink-secondary">{t("childProfile.portalNote")}: {p.portalNote}</p>}
              </li>
            ))}
          </ul>
        </section>
      ),
    communication: (
        <section>
          <h2 className={sectionTitle}>{t("person.communication")}</h2>
          {data.emailLogs.length === 0 && <p className="text-[13px] text-ink-secondary">{t("person.noEmails")}</p>}
          <ul className="flex flex-col gap-1 text-[12.5px] text-ink-secondary">
            {data.emailLogs.map((l) => (
              <li key={l.id}>
                {new Date(l.sentAt).toLocaleString("cs-CZ")} · {l.email} ·{" "}
                <span className={l.status === "sent" ? "text-pine" : "text-red-600"}>{l.status === "sent" ? t("childProfile.sent") : `${t("childProfile.failed")} (${l.errorMessage ?? ""})`}</span>
              </li>
            ))}
          </ul>
        </section>
      ),
    ...(allows(view, "deletePerson") && { delete: (
        <section className="mt-4 rounded-lg border border-red-300 p-3">
          <h2 className="text-[14px] font-semibold text-red-700">{t("personDelete.title")}</h2>
          <p className="mb-2 text-[12.5px] text-ink-secondary">{t("personDelete.hint")}</p>
          {deletePreview ? (
            <div className="flex flex-col gap-2 text-[13px] text-ink">
              <p>{t("personDelete.willDelete")}</p>
              <ul className="list-disc pl-5">
                {deletePreview.registrations.map((r) => (
                  <li key={r.id}>
                    {t("personDelete.registration")}{" "}
                    <Link href={`/events/${r.eventId}/participants/${r.id}`} className="text-ember hover:underline">
                      {r.eventName}
                    </Link>
                    {r.isTest && ` (${t("personDelete.test")})`}
                  </li>
                ))}
                {(["documents", "guardians", "emailLogs", "pendingChanges"] as const).filter((k) => deletePreview[k] > 0).map((k) => (
                  <li key={k}>{t(`personDelete.${k}`, { n: String(deletePreview[k]) })}</li>
                ))}
                {deletePreview.linkedPayers + deletePreview.vehicles > 0 && <li>{t("personDelete.unlinked", { n: String(deletePreview.linkedPayers + deletePreview.vehicles) })}</li>}
                {deletePreview.family && <li>{t("personDelete.family", { name: deletePreview.family })}</li>}
              </ul>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    if (!(await confirm({ message: t("personDelete.confirm", { name: data.name }), danger: true }))) return;
                    setSaving(true);
                    const res = await fetch(`/api/children/${childId}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: true }) });
                    setSaving(false);
                    if (res.ok) router.push("/children");
                    else setMessage(t("personDelete.failed"));
                  }}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {t("personDelete.button")}
                </button>
                <button type="button" onClick={() => setDeletePreview(null)} className={btn}>
                  {t("common.cancel")}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={async () => {
                const res = await fetch(`/api/children/${childId}?preview=1`, { method: "DELETE" });
                if (res.ok) setDeletePreview((await res.json()).preview);
              }}
              className="rounded-lg border border-red-300 px-3 py-1.5 text-[13px] text-red-700 hover:bg-red-50"
            >
              {t("personDelete.check")}
            </button>
          )}
        </section>
      ) }),
  };
  return <>{children(cards)}</>;
}
