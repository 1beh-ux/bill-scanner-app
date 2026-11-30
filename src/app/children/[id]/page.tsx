"use client";
import type { PersonDeletePreview } from "@/lib/person-delete";
import ProfileGroups, { type GField } from "@/components/person/ProfileGroups";
import { allows, resolveView, type ViewsSetting } from "@/lib/person-view";
import { calculateAge } from "@/lib/age";
import type { PersonContext } from "@/lib/person-contexts";
import AdultFoodCard from "@/components/adults/AdultFoodCard";

import { Fragment, use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "@/lib/i18n";
import { useConfirm } from "@/components/ConfirmDialog";
import PendingChanges, { type PendingChange } from "@/components/children/PendingChanges";
import PersonDocuments from "@/components/children/PersonDocuments";
import { copyPortalLink, portalComposeHref } from "@/components/children/portal-link";
import { appliesTo, type FieldAudience, type FieldLevel } from "@/lib/registration-fields";
import GuardianExtraInputs, { useGuardianFields } from "@/components/registration/GuardianExtraInputs";

// Admin child detail (docs/registration-portal-spec.md B): the whole profile --
// every org-wide field whatever its portal access -- guardians, linked events,
// pending parent changes and the portal link tools. Saving pushes the changed
// values into the child's upcoming registration-connected events.
type Field = { key: string; label: string; fieldType: string; options: unknown; active: boolean; portalAccess: "edit" | "approval" | "read" | "hidden"; audience: FieldAudience; level: FieldLevel; profileSection?: string | null };
type Guardian = { name: string; email: string; relationship: string; phone: string; receivesCommunications: boolean; extra?: Record<string, string> };
type Detail = {
  id: string;
  name: string;
  dateOfBirth: string | null;
  isAdult: boolean;
  external?: boolean;
  // Kuchyně (adults): allergen codes, diet flags, a note.
  allergens: string[];
  dietFlags: string[];
  dietNote: string | null;
  // "Neaktivní" (slice 8 #2): since when, by whom, the note.
  leftAt: string | null;
  leftVia: "portal" | "admin" | null;
  leftNote: string | null;
  family: { id: string; name: string } | null;
  authors?: { id: string; canonicalName: string }[];
  vehicles?: { id: string; label: string }[];
  values: Record<string, string>;
  // Calculated organization fields (2026-11-29): shown read-only, never saved.
  calculated?: Record<string, { value: string; kind: string; from: string }>;
  sections?: { key: string; label: string }[];
  contexts?: PersonContext[];
  fields: Field[];
  guardians: { name: string | null; email: string; relationship: string | null; phone: string | null; receivesCommunications: boolean; extra?: Record<string, string> | null }[];
  participants: {
    id: string;
    registrationStatus: "pending" | "accepted";
    active: boolean;
    portalNote: string | null;
    category: string | null;
    event: { id: string; name: string; startDate: string; status: "active" | "closed"; kind: "event" | "membership"; membershipYear: number | null; registrationConnected: boolean };
  }[];
  pendingChanges: PendingChange[];
  emailLogs: { id: string; email: string; status: "sent" | "failed"; errorMessage: string | null; sentAt: string; subject: string | null }[];
  portalUrl: string | null;
};

const inputClass =
  "w-full rounded-lg border border-mist bg-paper-2 px-3 py-2 text-[14px] text-ink focus:outline-none focus:ring-1 focus:ring-ember";
const btn = "rounded-lg border border-mist px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2 disabled:opacity-50";
const sectionTitle = "mb-2 text-[13px] font-semibold uppercase tracking-wide text-ink-secondary";
const date = (d: string | null) => (d ? new Date(d).toLocaleDateString("cs-CZ", { timeZone: "UTC" }) : "—");
const BUILTINS = ["participant_first_name", "participant_last_name", "datum_narozeni"] as const;

export default function ChildDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t, role, roleLoaded } = useTranslations();
  const router = useRouter();
  const confirm = useConfirm();
  const [deletePreview, setDeletePreview] = useState<PersonDeletePreview | null>(null);
  // Osoba page (2026-11-29): the picked event context ("" = everything) and the section being edited.
  const [ctxId, setCtxId] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The engine's "Vše o osobě" view (organization settings, 2026-11-30).
  const [orgViews, setOrgViews] = useState<ViewsSetting>({});
  useEffect(() => {
    fetch("/api/person-view").then((r) => (r.ok ? r.json() : null)).then((d) => d && setOrgViews(d.orgViews)).catch(() => {});
  }, []);
  // Opened from an event's participant detail: that event as the context.
  useEffect(() => {
    const akce = new URLSearchParams(window.location.search).get("akce");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (akce) setCtxId(akce);
  }, []);
  const [data, setData] = useState<Detail | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [guardians, setGuardians] = useState<Guardian[]>([]);
  const guardianFields = useGuardianFields();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (roleLoaded && role !== "admin") router.replace("/events");
  }, [roleLoaded, role, router]);

  async function load() {
    const res = await fetch(`/api/children/${id}`);
    if (!res.ok) return setNotFound(true);
    const d: Detail = await res.json();
    setData(d);
    setValues(d.values);
    setGuardians(
      d.guardians.map((g) => ({ name: g.name ?? "", email: g.email, relationship: g.relationship ?? "", phone: g.phone ?? "", receivesCommunications: g.receivesCommunications, extra: g.extra ?? {} }))
    );
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);



  // Adult member (slice 3 A): leaders/supporters are people in the register too.
  async function setAdult(isAdult: boolean) {
    const res = await fetch(`/api/children/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isAdult }) });
    setMessage(res.ok ? t("childProfile.saved") : t("children.errorFailed"));
    if (res.ok) load();
  }

  // An adult from outside the organization (2026-10-29): in Lidé for the events, never a member.
  async function setExternal(external: boolean) {
    const res = await fetch(`/api/children/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ external }) });
    setMessage(res.ok ? t("childProfile.saved") : t("children.errorFailed"));
    if (res.ok) load();
  }

  // "Neaktivní" (slice 8 #2): the admin marks / unmarks; nothing is deleted.
  async function setInactive(inactive: boolean) {
    const res = await fetch(`/api/children/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ inactive }) });
    setMessage(res.ok ? t("childProfile.saved") : t("children.errorFailed"));
    if (res.ok) load();
  }

  async function action(body: object): Promise<Response> {
    setSaving(true);
    setMessage(null);
    const res = await fetch(`/api/children/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setSaving(false);
    return res;
  }

  async function saveGuardians() {
    const res = await action({ action: "guardians", guardians: guardians.filter((g) => g.email.trim()) });
    setMessage(res.ok ? t("childProfile.saved") : t("childProfile.guardiansInvalid"));
    if (res.ok) load();
  }

  async function copyLink() {
    const ok = await copyPortalLink(id);
    setMessage(ok ? t("childProfile.linkCopied", { name: data?.name ?? "" }) : t("children.errorFailed"));
    if (ok && !data?.portalUrl) load();
  }

  async function regenerate() {
    if (!(await confirm({ message: t("childProfile.newLinkConfirm"), danger: true }))) return;
    const res = await action({ action: "token", regenerate: true });
    setMessage(res.ok ? t("childProfile.newLinkDone") : t("children.errorFailed"));
    load();
  }

  if (!roleLoaded || role !== "admin") return null;
  const back = (
    <Link href="/children" className="text-[13px] text-ink-secondary hover:text-ink">
      ← {t("children.title")}
    </Link>
  );
  if (notFound) return <div className="mx-auto max-w-5xl p-4 md:p-8">{back}<p className="mt-4 text-[14px] text-ink-secondary">{t("childProfile.notFound")}</p></div>;
  if (!data) return <div className="p-8 text-[14px] text-ink-secondary">{t("common.loading")}</div>;

  const labelOf = (key: string) =>
    key === "participant_first_name"
      ? t("participantsPage.firstNameLabel")
      : key === "participant_last_name"
        ? t("participantsPage.lastNameLabel")
        : key === "datum_narozeni"
          ? t("participantsPage.dobLabel")
          : (data.fields.find((f) => f.key === key)?.label ?? key);
  const accessBadge = (access: Field["portalAccess"]) =>
    access !== "hidden" && (
      <span className="ml-1.5 rounded bg-paper-2 px-1.5 py-0.5 text-[11px] text-ink-secondary">{t(`portalAccess.${access}`)}</span>
    );
  // Slice 5: only the person's audience, but a stored value is never hidden.
  const shownField = (f: Field) => (f.active && appliesTo(f.audience, data.isAdult)) || !!values[f.key];
  // The one person page, "Vše o osobě" (2026-11-30): the fields in the order and sections parents see; an empty
  // field says which of the person's current events need it; an event chip shows the person as that event does.
  const ctx = (data.contexts ?? []).find((c) => c.participantId === ctxId) ?? null;
  const profileFields: GField[] = [
    ...BUILTINS.map((k) => ({ key: k, label: labelOf(k), fieldType: k === "datum_narozeni" ? "date" : "text", options: null, builtin: true })),
    ...data.fields.filter(shownField).map((f) => ({ key: f.key, label: f.label, fieldType: f.fieldType, options: f.options, level: f.level, profileSection: f.profileSection ?? null, portalAccess: f.portalAccess })),
  ];
  const needs: Record<string, string[]> = {};
  for (const c of (data.contexts ?? []).filter((x) => x.current)) for (const k of c.missing) (needs[k] ??= []).push(c.eventName);
  async function saveValues(draft: Record<string, string>) {
    const res = await fetch(`/api/children/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ values: draft }) });
    setMessage(res.ok ? t("childProfile.saved") : t("children.errorFailed"));
    if (res.ok) await load();
    return res.ok;
  }
  // Reordering (admin): the order + section of every field and the sections' order -- the organization's settings.
  async function saveOrder(order: { key: string; section: string | null; level: "basic" | "detailed" }[], sectionOrder: string[]) {
    const byKey = new Map(data!.fields.map((f) => [f.key, f]));
    const shownKeys = new Set(order.map((o) => o.key));
    const items = [...order.map((o) => ({ key: o.key, profileSection: o.section })), ...data!.fields.filter((f) => !shownKeys.has(f.key)).map((f) => ({ key: f.key }))];
    const res = await fetch("/api/participant-field-templates/order", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }) });
    const levels = order.filter((o) => (byKey.get(o.key)?.level ?? "basic") !== o.level);
    await Promise.all(levels.map((o) => fetch(`/api/participant-field-templates/${encodeURIComponent(o.key)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ level: o.level }) })));
    const secs = sectionOrder.map((k) => (data!.sections ?? []).find((x) => x.key === k)).filter(Boolean);
    const res2 = await fetch("/api/organizations/profile-sections", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sections: secs }) });
    setMessage(res.ok && res2.ok ? t("childProfile.saved") : t("children.errorFailed"));
    await load();
    return res.ok && res2.ok;
  }
  const memberYears = data.participants.filter((p) => p.event.kind === "membership" && p.registrationStatus === "accepted" && p.event.membershipYear).map((p) => p.event.membershipYear!);
  const age = data.dateOfBirth ? calculateAge(data.dateOfBirth) : null;
  const previewHref = `/children/nahled/${data.family ? `f_${data.family.id}` : id}`;
  const orgView = resolveView("org", orgViews);

  return (
    <div className="mx-auto max-w-6xl p-4 md:p-8">
      {back}
      {/* Header (the design): name, a few facts, the chips, the actions. The person's settings (adult, outside the
          organization, inactive, the portal link) are under "⋯ Nastavení osoby". */}
      <div className="mb-4 mt-2 flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-baseline gap-2">
            <h1 className="text-[24px] font-semibold text-ink">{data.name}</h1>
            <span className="text-[14px] text-ink-secondary">
              {age != null && t("person.ageYears", { n: String(age) })}
              {` · ${t(data.isAdult ? "person.adult" : "person.child")}`}
              {data.family && ` · ${t("families.memberOf", { name: data.family.name })}`}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[...new Set(memberYears)].sort((x, y) => y - x).slice(0, 2).map((y) => (
              <span key={y} className="rounded-full bg-pine/15 px-2.5 py-0.5 text-[12.5px] font-medium text-pine">{t("person.memberYear", { year: String(y) })}</span>
            ))}
            {data.leftAt && <span className="rounded-full bg-mist px-2.5 py-0.5 text-[12.5px] text-ink-secondary">{t("people.inactive")}</span>}
            {data.external && <span className="rounded-full bg-mist px-2.5 py-0.5 text-[12.5px] text-ink-secondary">{t("people.external")}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={previewHref} className={btn}>
            {t("portalPreview.open")}
          </Link>
          <button onClick={() => router.push(portalComposeHref([id]))} className={btn}>
            {t("childProfile.sendLink")}
          </button>
          <button onClick={copyLink} disabled={saving} className={btn}>
            {t("childProfile.copyLink")}
          </button>
          <button type="button" onClick={() => setSettingsOpen((o) => !o)} aria-expanded={settingsOpen} className={btn}>
            ⋯ {t("person.settings")}
          </button>
        </div>
      </div>
      {settingsOpen && (
        <section className="mb-4 flex flex-col gap-2 rounded-lg border border-mist bg-paper-2 p-3 text-[13px] text-ink">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={data.isAdult} disabled={saving} onChange={(e) => setAdult(e.target.checked)} />
            {t("people.isAdult")}
          </label>
          {data.isAdult && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={!!data.external} disabled={saving} onChange={(e) => setExternal(e.target.checked)} />
              {t("people.external")}
            </label>
          )}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={!!data.leftAt} disabled={saving} onChange={(e) => setInactive(e.target.checked)} />
            {t("people.inactive")}
            {data.leftAt && (
              <span className="text-ink-secondary">
                — {t(data.leftVia === "portal" ? "people.leftViaPortal" : "people.leftViaAdmin", { date: date(data.leftAt) })}
                {data.leftNote && `: ${data.leftNote}`}
              </span>
            )}
          </label>
          {data.isAdult && (
            <p className="text-ink-secondary">
              {data.authors?.length ? t("payerLink.adultLinked", { names: data.authors.map((a) => a.canonicalName).join(", ") }) : t("payerLink.adultNotLinked")}{" "}
              <a href="/authors" className="text-ember hover:underline">{t("nav.authors")}</a>
              {!!data.vehicles?.length && <> · {t("payerLink.adultVehicles", { names: data.vehicles.map((v) => v.label).join(", ") })}</>}
            </p>
          )}
          <p className="text-ink-secondary">
            {data.portalUrl ? t("childProfile.portalHasLink") : t("childProfile.portalNoLink")}
            {data.family && ` ${t("families.childLinkHint", { name: data.family.name })}`}
          </p>
          {data.portalUrl && (
            <button onClick={regenerate} disabled={saving} className={btn + " self-start"}>
              {t("childProfile.newLink")}
            </button>
          )}
        </section>
      )}
      {message && <p className="mb-4 text-[13px] text-ink">{message}</p>}

      <div className="flex flex-col gap-6">
        {/* The event context: everything about the person, or as one event sees them. */}
        {(data.contexts ?? []).length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-mist bg-paper-2 px-3 py-2">
            <span className="text-[12px] font-semibold uppercase tracking-wide text-ink-secondary">{t("person.context")}</span>
            {[{ participantId: "", label: t("person.contextAll") }, ...(data.contexts ?? []).map((c) => ({ participantId: c.participantId, label: c.eventName }))].map((c) => (
              <button
                key={c.participantId || "all"}
                type="button"
                onClick={() => setCtxId(c.participantId)}
                className={"rounded-full border px-3 py-1 text-[13px] " + (ctxId === c.participantId ? "border-ember bg-ember font-medium text-white" : "border-mist bg-paper text-ink hover:bg-paper-2")}
              >
                {c.label}
              </button>
            ))}
            {ctx && <span className="ml-auto text-[12px] text-ink-secondary">{t("person.contextHint")}</span>}
          </div>
        )}

        <div className="flex flex-wrap items-start gap-6">
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
            <ProfileGroups
              fields={profileFields}
              sections={data.sections ?? []}
              values={data.values}
              calculated={data.calculated}
              used={ctx ? new Set(ctx.used) : null}
              needs={ctx ? Object.fromEntries(ctx.missing.map((k) => [k, [ctx.eventName]])) : needs}
              hideUnused={false}
              hiddenFields={orgView.hiddenFields}
              hiddenGroups={orgView.hiddenBlocks.filter((b) => b.startsWith("group:"))}
              canEdit={() => allows(orgView, "editProfile")}
              onSave={saveValues}
              reorder={ctx || !allows(orgView, "reorder") ? undefined : { onSaveOrder: saveOrder }}
              t={t}
            />
          </div>

          <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-6">
            {ctx && (
              <section className="rounded-lg border-2 border-ember p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-[15px] font-semibold text-ink">{ctx.eventName}</h2>
                  <span className="text-[13px] text-ink-secondary">
                    {t(ctx.status === "accepted" ? "person.statusAccepted" : "person.statusPending")}
                    {ctx.price != null && ` · ${ctx.price} Kč`}
                    {ctx.missing.length > 0 && <span className="text-amber-700"> · {t("person.missingCount", { n: String(ctx.missing.length) })}</span>}
                  </span>
                </div>
                {ctx.docs.length > 0 && (
                  <p className="mt-1 text-[13px] text-ink">{ctx.docs.map((d) => `${d.state === "received" ? "✓" : d.state === "pending" ? "…" : "✗"} ${d.name}`).join(" · ")}</p>
                )}
                <div className="mt-2 flex flex-wrap gap-2">
                  <Link href={`/events/${ctx.eventId}/participants/${ctx.participantId}`} className={btn}>{t("person.openInEvent")}</Link>
                  <Link href={`/events/${ctx.eventId}/health/participants/${ctx.participantId}`} className={btn}>{t("person.openHealth")}</Link>
                </div>
              </section>
            )}
            <PendingChanges changes={data.pendingChanges} onDecided={load} />
            <section className="flex flex-col gap-2">
              <h2 className={sectionTitle}>
                {/* An adult's first contact row is their own e-mail and phone (2026-11-26), not a guardian. */}
                {t(data.isAdult ? "person.ownContactTitle" : "participantDetail.guardiansTitle")}
                {accessBadge("edit")}
              </h2>
              {guardians.map((g, i) => {
                const patch = (p: Partial<Guardian>) => setGuardians((prev) => prev.map((x, j) => (j === i ? { ...x, ...p } : x)));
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
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setGuardians((prev) => [...prev, { name: data.isAdult && prev.length === 0 ? data.name : "", email: "", relationship: "", phone: "", receivesCommunications: true }])}
                  className={btn}
                >
                  {t(data.isAdult && guardians.length === 0 ? "person.addOwnContact" : "participantDetail.addGuardianButton")}
                </button>
                <button type="button" onClick={saveGuardians} disabled={saving} className={btn}>
                  {t("childProfile.saveGuardians")}
                </button>
              </div>
              <p className="text-[11.5px] text-ink-secondary">{t(data.isAdult ? "person.ownContactHint" : "childProfile.guardiansHint")}</p>
            </section>

            <PersonDocuments childId={id} />

            {data.isAdult && <AdultFoodCard key={data.id} childId={id} initial={{ allergens: data.allergens ?? [], dietFlags: data.dietFlags ?? [], dietNote: data.dietNote }} />}

            <section>
              <h2 className={sectionTitle}>{t("children.colEvents")}</h2>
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

            {data.emailLogs.length > 0 && (
              <section>
                <h2 className={sectionTitle}>{t("childProfile.sentLinksTitle")}</h2>
                <ul className="flex flex-col gap-1 text-[12.5px] text-ink-secondary">
                  {data.emailLogs.map((l) => (
                    <li key={l.id}>
                      {new Date(l.sentAt).toLocaleString("cs-CZ")} · {l.email} ·{" "}
                      <span className={l.status === "sent" ? "text-pine" : "text-red-600"}>{l.status === "sent" ? t("childProfile.sent") : `${t("childProfile.failed")} (${l.errorMessage ?? ""})`}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
        {/* Smazat osobu (2026-11-29, admins): what goes with them first, then a second confirmation. */}
        <section className="mt-10 rounded-lg border border-red-300 p-3">
          <h2 className="text-[14px] font-semibold text-red-700">{t("personDelete.title")}</h2>
          <p className="mb-2 text-[12.5px] text-ink-secondary">{t("personDelete.hint")}</p>
          {deletePreview ? (
            <div className="flex flex-col gap-2 text-[13px] text-ink">
              <p>{t("personDelete.willDelete")}</p>
              <ul className="list-disc pl-5">
                {deletePreview.registrations.map((r) => (
                  <li key={r.id}>
                    {t("personDelete.registration")}{" "}
                    <Link href={`/events/${r.eventId}/participants/${r.id}`} className="text-ember hover:underline">{r.eventName}</Link>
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
                    const res = await fetch(`/api/children/${id}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: true }) });
                    setSaving(false);
                    if (res.ok) router.push("/children");
                    else setMessage(t("personDelete.failed"));
                  }}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {t("personDelete.button")}
                </button>
                <button type="button" onClick={() => setDeletePreview(null)} className="rounded-lg border border-mist px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2">{t("common.cancel")}</button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={async () => {
                const res = await fetch(`/api/children/${id}?preview=1`, { method: "DELETE" });
                if (res.ok) setDeletePreview((await res.json()).preview);
              }}
              className="rounded-lg border border-red-300 px-3 py-1.5 text-[13px] text-red-700 hover:bg-red-50"
            >
              {t("personDelete.check")}
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
