"use client";
import type { PersonDeletePreview } from "@/lib/person-delete";
import CalcValue, { CalcMark } from "@/components/fields/CalcValue";
import type { PersonContext } from "@/lib/person-contexts";
import { formatFieldValue } from "@/lib/participant-fields";
import AdultFoodCard from "@/components/adults/AdultFoodCard";

import { Fragment, use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "@/lib/i18n";
import { useConfirm } from "@/components/ConfirmDialog";
import { toBoolean } from "@/lib/participant-fields";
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
const btnPrimary = "rounded-lg bg-ember px-4 py-2 text-[14px] font-medium text-white hover:bg-ember-hover disabled:opacity-50";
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
  const [editing, setEditing] = useState<string | null>(null);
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

  async function saveProfile() {
    setSaving(true);
    setMessage(null);
    const res = await fetch(`/api/children/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ values }) });
    setSaving(false);
    setMessage(res.ok ? t("childProfile.saved") : t("children.errorFailed"));
    if (res.ok) load();
  }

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
  const setValue = (key: string, v: string) => setValues((p) => ({ ...p, [key]: v }));
  // Slice 5: only the person's audience, but a stored value is never hidden.
  const shownField = (f: Field) => (f.active && appliesTo(f.audience, data.isAdult)) || !!values[f.key];
  // Sections as parents see them: Základní, Podrobné, the organization's own, then Interní (hidden from parents).
  type Item = { key: string; label: string; builtin?: boolean; field?: Field };
  const validSection = (f: Field) => !!f.profileSection && (data.sections ?? []).some((x) => x.key === f.profileSection);
  const shown = data.fields.filter(shownField);
  const asItem = (f: Field): Item => ({ key: f.key, label: f.label, field: f });
  const groups: { id: string; title: string; note?: string; items: Item[] }[] = [
    { id: "basic", title: t("person.groupBasic"), items: [...BUILTINS.map((k) => ({ key: k, label: labelOf(k), builtin: true })), ...shown.filter((f) => f.portalAccess !== "hidden" && f.level !== "detailed" && !validSection(f)).map(asItem)] },
    { id: "detailed", title: t("person.groupDetailed"), items: shown.filter((f) => f.portalAccess !== "hidden" && f.level === "detailed" && !validSection(f)).map(asItem) },
    ...(data.sections ?? []).map((sec) => ({ id: `s:${sec.key}`, title: sec.label, items: shown.filter((f) => f.portalAccess !== "hidden" && f.profileSection === sec.key).map(asItem) })),
    { id: "internal", title: t("person.groupInternal"), note: t("person.groupInternalNote"), items: shown.filter((f) => f.portalAccess === "hidden").map(asItem) },
  ].filter((g) => g.items.length > 0);
  const ctx = (data.contexts ?? []).find((c) => c.participantId === ctxId) ?? null;
  const startEdit = (gid: string) => {
    setValues({ ...data.values });
    setEditing(gid);
  };

  return (
    <div className="mx-auto max-w-5xl p-4 md:p-8">
      {back}
      <h1 className="mb-1 mt-2 text-[22px] font-semibold text-ink">{data.name}</h1>
      <p className="mb-2 text-[13px] text-ink-secondary">
        {t("children.colBirth")}: {date(data.dateOfBirth)}
      </p>
      {data.isAdult && (
        <p className="mb-2 text-[13px] text-ink-secondary">
          {data.authors?.length ? t("payerLink.adultLinked", { names: data.authors.map((a) => a.canonicalName).join(", ") }) : t("payerLink.adultNotLinked")}{" "}
          <a href="/authors" className="text-ember hover:underline">
            {t("nav.authors")}
          </a>
          {!!data.vehicles?.length && <> · {t("payerLink.adultVehicles", { names: data.vehicles.map((v) => v.label).join(", ") })}</>}
        </p>
      )}
      <label className="mb-5 flex items-center gap-2 text-[13px] text-ink">
        <input type="checkbox" checked={data.isAdult} disabled={saving} onChange={(e) => setAdult(e.target.checked)} />
        {t("people.isAdult")}
      </label>
      {data.isAdult && (
        <label className="-mt-3 mb-5 flex items-center gap-2 text-[13px] text-ink">
          <input type="checkbox" checked={!!data.external} disabled={saving} onChange={(e) => setExternal(e.target.checked)} />
          {t("people.external")}
        </label>
      )}
      <label className="-mt-3 mb-5 flex items-center gap-2 text-[13px] text-ink">
        <input type="checkbox" checked={!!data.leftAt} disabled={saving} onChange={(e) => setInactive(e.target.checked)} />
        {t("people.inactive")}
        {data.leftAt && (
          <span className="text-ink-secondary">
            — {t(data.leftVia === "portal" ? "people.leftViaPortal" : "people.leftViaAdmin", { date: date(data.leftAt) })}
            {data.leftNote && `: ${data.leftNote}`}
          </span>
        )}
      </label>
      {data.family && <p className="-mt-3 mb-5 text-[13px] text-ink-secondary">{t("families.memberOf", { name: data.family.name })}</p>}
      {message && <p className="mb-4 text-[13px] text-ink">{message}</p>}

      <div className="flex flex-col gap-8">
        <section className="rounded-lg border border-mist bg-paper-2 p-3">
          <h2 className={sectionTitle}>{t("childProfile.portalTitle")}</h2>
          <p className="mb-2 text-[12.5px] text-ink-secondary">{data.portalUrl ? t("childProfile.portalHasLink") : t("childProfile.portalNoLink")}</p>
          {data.family && <p className="mb-2 text-[12.5px] text-ink-secondary">{t("families.childLinkHint", { name: data.family.name })}</p>}
          <div className="flex flex-wrap gap-2">
            <button onClick={copyLink} disabled={saving} className={btn}>
              {t("childProfile.copyLink")}
            </button>
            {/* Read-only preview of what the parents see (a family member: the family's portal). */}
            <Link href={`/children/nahled/${data.family ? `f_${data.family.id}` : id}`} className={btn}>
              {t("portalPreview.open")}
            </Link>
            {data.portalUrl && (
              <button onClick={regenerate} disabled={saving} className={btn}>
                {t("childProfile.newLink")}
              </button>
            )}
            <button onClick={() => router.push(portalComposeHref([id]))} className={btn}>
              {t("childProfile.sendLink")}
            </button>
          </div>
        </section>

        <PendingChanges changes={data.pendingChanges} onDecided={load} />

        {/* The event context (2026-11-29): everything about the person, or as one event sees them. */}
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
              <p className="mt-1 text-[13px] text-ink">
                {ctx.docs.map((d) => `${d.state === "received" ? "✓" : d.state === "pending" ? "…" : "✗"} ${d.name}`).join(" · ")}
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <Link href={`/events/${ctx.eventId}/participants/${ctx.participantId}`} className={btn}>{t("person.openInEvent")}</Link>
              <Link href={`/events/${ctx.eventId}/health/participants/${ctx.participantId}`} className={btn}>{t("person.openHealth")}</Link>
            </div>
          </section>
        )}

        <div className="grid gap-8 lg:grid-cols-2">
          {/* Osoba (2026-11-29, docs/person-views-analysis-2026-11-29.md): the person's fields in the sections and
              order parents see (Pole → Portál), "Interní" = hidden from parents; an event context marks what that
              event uses (●) and what it needs and is missing (amber). Editing per section (✎). */}
          <section className="flex flex-col gap-3">
            <h2 className={sectionTitle}>{t("childProfile.profileTitle")}</h2>
            {groups.map((g) => {
              const edit = editing === g.id;
              return (
                <div key={g.id} className="rounded-lg border border-mist p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="text-[12.5px] font-semibold uppercase tracking-wide text-ink-secondary">
                      {g.title}
                      {g.note && <span className="ml-1 font-normal normal-case tracking-normal">· {g.note}</span>}
                    </h3>
                    {!edit && (
                      <button type="button" onClick={() => startEdit(g.id)} className="rounded-lg border border-mist px-2 py-0.5 text-[12px] text-ink-secondary hover:bg-paper-2 hover:text-ink">
                        ✎ {t("person.editSection")}
                      </button>
                    )}
                  </div>
                  <div className={edit ? "flex flex-col gap-3" : "grid gap-x-4 gap-y-2 sm:grid-cols-2"}>
                    {g.items.map((it) => {
                      const used = !ctx || ctx.used.includes(it.key) || it.builtin;
                      const missing = !!ctx && ctx.missing.includes(it.key);
                      const calc = data.calculated?.[it.key];
                      if (edit && !calc) {
                        return it.builtin ? (
                          <label key={it.key} className="text-[13px] text-ink-secondary">
                            {labelOf(it.key)}
                            <input type={it.key === "datum_narozeni" ? "date" : "text"} value={values[it.key] ?? ""} onChange={(e) => setValue(it.key, e.target.value)} className={inputClass + " mt-1"} />
                          </label>
                        ) : (
                          <ProfileInput key={it.key} field={it.field!} value={values[it.key] ?? ""} onChange={(v) => setValue(it.key, v)} badge={accessBadge(it.field!.portalAccess)} />
                        );
                      }
                      if (edit && calc) return <CalcValue key={it.key} label={it.label} value={calc.value} info={calc} t={t} />;
                      return (
                        <div key={it.key} className={"min-w-0 rounded-lg px-2 py-1 " + (missing ? "border border-amber-500/70 bg-amber-500/10" : "") + (used ? "" : " opacity-45")}>
                          <div className="flex items-start gap-1.5 text-[12px] text-ink-secondary">
                            {ctx && <span aria-hidden="true" className={"mt-1 inline-block h-2 w-2 shrink-0 rounded-full " + (used ? "bg-ember" : "border border-ink-secondary/50")} />}
                            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{it.label}</span>
                            {calc && <CalcMark info={calc} t={t} />}
                            {it.field && it.field.portalAccess !== "hidden" && <span className="shrink-0 text-[10.5px]">{t(`portalAccess.${it.field.portalAccess}`)}</span>}
                          </div>
                          <div className="text-[14px] text-ink [overflow-wrap:anywhere]">{calc ? calc.value || "—" : it.field ? formatFieldValue(values[it.key], it.field.fieldType as never, it.field.options) : values[it.key] || "—"}</div>
                          {missing && <div className="text-[11.5px] text-amber-700">{t("person.missingFor", { event: ctx!.eventName })}</div>}
                        </div>
                      );
                    })}
                  </div>
                  {edit && (
                    <div className="mt-3 flex gap-2">
                      <button type="button" onClick={async () => (await saveProfile(), setEditing(null))} disabled={saving} className={btnPrimary}>
                        {saving ? t("common.loading") : t("common.save")}
                      </button>
                      <button type="button" onClick={() => (setValues({ ...data.values }), setEditing(null))} className={btn}>
                        {t("common.cancel")}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          <div className="flex flex-col gap-8">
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

// One org-wide field by its type; values are plain strings ("true"/"false" for booleans), as on participants.
function ProfileInput({ field, value, onChange, badge }: { field: Field; value: string; onChange: (v: string) => void; badge: React.ReactNode }) {
  if (field.fieldType === "boolean" || field.fieldType === "consent") {
    return (
      <label className="flex items-center gap-2 text-[13px] text-ink-secondary">
        <input type="checkbox" checked={toBoolean(value, field.options) === "true"} onChange={(e) => onChange(String(e.target.checked))} />
        {field.label}
        {badge}
      </label>
    );
  }
  const options = Array.isArray(field.options) ? field.options.filter((o): o is string => typeof o === "string") : [];
  return (
    <label className="text-[13px] text-ink-secondary">
      {field.label}
      {badge}
      {field.fieldType === "select" ? (
        <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass + " mt-1"}>
          <option value="">—</option>
          {[...new Set([...options, ...(value && !options.includes(value) ? [value] : [])])].map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : field.fieldType === "longtext" || field.fieldType === "multi" ? (
        // Several choices: one per line here (the portal shows ticks).
        <textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass + " mt-1"} />
      ) : (
        <input
          type={field.fieldType === "number" ? "number" : field.fieldType === "date" ? "date" : field.fieldType === "email" ? "email" : field.fieldType === "phone" ? "tel" : "text"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={inputClass + " mt-1"}
        />
      )}
    </label>
  );
}
