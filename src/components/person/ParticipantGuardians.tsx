"use client";

import { Fragment, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { useConfirm } from "@/components/ConfirmDialog";
import GuardianExtraInputs, { useGuardianFields } from "@/components/registration/GuardianExtraInputs";

// A registration's guardians (moved from the participant detail, 2026-11-30): edit in place, the organization's own
// guardian fields, add / delete. An adult's first row is their own e-mail and phone.
export type EditGuardian = { id: string; name: string; email: string; relationship: string; phone: string; receivesCommunications: boolean; extra?: Record<string, string> };
const inputClass = "w-full rounded-lg border border-mist bg-paper-2 px-3 py-2 text-[14px] text-ink focus:outline-none focus:ring-1 focus:ring-ember";
const btnSecondary = "rounded-lg border border-mist px-3 py-2 text-[13px] text-ink hover:bg-paper-2 disabled:opacity-50";
const empty = { name: "", email: "", relationship: "", phone: "" };

export default function ParticipantGuardians({ participantId, isAdult, initial, editable }: { participantId: string; isAdult: boolean; initial: EditGuardian[]; editable: boolean }) {
  const { t } = useTranslations();
  const confirm = useConfirm();
  const guardianFields = useGuardianFields();
  const [guardians, setGuardians] = useState<EditGuardian[]>(initial);
  const [newGuardian, setNewGuardian] = useState(empty);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const patch = (gid: string, p: Partial<EditGuardian>) => setGuardians((prev) => prev.map((g) => (g.id === gid ? { ...g, ...p } : g)));
  async function save(gid: string) {
    const g = guardians.find((x) => x.id === gid);
    if (!g) return;
    setSavingId(gid);
    const res = await fetch(`/api/participants/${participantId}/guardians/${gid}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: g.name.trim() || null, email: g.email.trim(), relationship: g.relationship.trim() || null, phone: g.phone.trim() || null, receivesCommunications: g.receivesCommunications, extra: g.extra ?? {} }),
    });
    setSavingId(null);
    if (res.ok) setSavedId(gid);
  }
  async function remove(gid: string) {
    if (!(await confirm({ message: t("participantDetail.confirmDeleteGuardian"), danger: true }))) return;
    setSavingId(gid);
    await fetch(`/api/participants/${participantId}/guardians/${gid}`, { method: "DELETE" });
    setSavingId(null);
    setGuardians((prev) => prev.filter((g) => g.id !== gid));
  }
  async function add() {
    if (!newGuardian.email.trim()) return;
    setSavingId("new");
    const res = await fetch(`/api/participants/${participantId}/guardians`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newGuardian.name.trim() || undefined, email: newGuardian.email.trim(), relationship: newGuardian.relationship.trim() || undefined, phone: newGuardian.phone.trim() || undefined }),
    });
    setSavingId(null);
    if (!res.ok) return;
    const c = await res.json();
    setGuardians((prev) => [...prev, { id: c.id, name: c.name ?? "", email: c.email, relationship: c.relationship ?? "", phone: c.phone ?? "", receivesCommunications: c.receivesCommunications, extra: {} }]);
    setNewGuardian(empty);
  }
  if (!editable) {
    return (
      <ul className="flex flex-col gap-1.5 text-[13.5px] text-ink">
        {guardians.map((g, i) => (
          <li key={g.id} className="rounded-lg border border-mist/70 px-2 py-1.5">
            <strong>{isAdult && i === 0 ? t("person.ownContactTitle") : g.name || g.email}</strong>
            {g.relationship && <span className="text-ink-secondary"> · {g.relationship}</span>}
            <div className="text-ink-secondary">
              {g.email && <a href={`mailto:${g.email}`} className="text-ember hover:underline">{g.email}</a>}
              {g.phone && <> · <a href={`tel:${g.phone}`} className="text-ember hover:underline">{g.phone}</a></>}
            </div>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {guardians.map((g, i) => (
        <Fragment key={g.id}>
          {isAdult && i === 1 && <h3 className="mt-2 text-[13px] font-semibold text-ink-secondary">{t("person.adultGuardiansTitle")}</h3>}
          <div className="flex flex-col gap-2 rounded-lg border border-mist p-2">
            <div className="grid gap-2 sm:grid-cols-2">
              {!(isAdult && i === 0) && <input placeholder={t("common.name")} value={g.name} onChange={(e) => patch(g.id, { name: e.target.value })} className={inputClass} />}
              <input type="email" placeholder={t("participantDetail.guardianEmailLabel")} value={g.email} onChange={(e) => patch(g.id, { email: e.target.value })} className={inputClass} />
              {!(isAdult && i === 0) && <input placeholder={t("participantDetail.guardianRelationshipLabel")} value={g.relationship} onChange={(e) => patch(g.id, { relationship: e.target.value })} className={inputClass} />}
              <input type="tel" placeholder={t("participantDetail.guardianPhoneLabel")} value={g.phone} onChange={(e) => patch(g.id, { phone: e.target.value })} className={inputClass} />
              <GuardianExtraInputs fields={guardianFields} value={g.extra} onChange={(extra) => patch(g.id, { extra })} yesLabel={t("portal.yes")} compact />
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <input type="checkbox" checked={g.receivesCommunications} onChange={(e) => patch(g.id, { receivesCommunications: e.target.checked })} />
                {t("participantDetail.guardianReceivesLabel")}
              </label>
              <div className="flex items-center gap-3">
                {savedId === g.id && <span className="text-[12px] text-pine">✓</span>}
                <button type="button" onClick={() => save(g.id)} disabled={savingId === g.id} className="text-[13px] text-ember hover:underline disabled:opacity-50">
                  {t("common.save")}
                </button>
                <button type="button" onClick={() => remove(g.id)} disabled={savingId === g.id} className="text-[13px] text-red-600 hover:underline disabled:opacity-50">
                  {t("common.delete")}
                </button>
              </div>
            </div>
          </div>
        </Fragment>
      ))}
      <div className="grid gap-2 rounded-lg border border-dashed border-mist p-2 sm:grid-cols-[1fr_1fr_auto]">
        <input placeholder={t("common.name")} value={newGuardian.name} onChange={(e) => setNewGuardian((d) => ({ ...d, name: e.target.value }))} className={inputClass} />
        <input type="email" placeholder={t("participantDetail.guardianEmailLabel")} value={newGuardian.email} onChange={(e) => setNewGuardian((d) => ({ ...d, email: e.target.value }))} className={inputClass} />
        <button type="button" onClick={add} disabled={savingId === "new" || !newGuardian.email.trim()} className={btnSecondary}>
          {t("participantDetail.addGuardianButton")}
        </button>
      </div>
    </div>
  );
}
