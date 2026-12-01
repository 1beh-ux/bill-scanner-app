"use client";
import ProfileGroups, { groupFields, shownGroupCards, structureOf, type GField } from "@/components/person/ProfileGroups";
import { saveFieldOrder } from "@/components/person/save-field-order";
import PersonLayout, { type LayoutGroup } from "@/components/person/PersonLayout";
import { PersonBlocksOrNone, RegistrationOrNone, cardTitles, pick, saveViewLayout } from "@/components/person/layout-helpers";
import type { PendingChange } from "@/components/children/PendingChanges";
import { allows, contextList, resolveView, showsBlock, type LayoutEntry, type ViewContext, type ViewsSetting } from "@/lib/person-view";
import { calculateAge } from "@/lib/age";
import type { PersonContext } from "@/lib/person-contexts";

import { Fragment, use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "@/lib/i18n";
import { useConfirm } from "@/components/ConfirmDialog";
import { copyPortalLink, portalComposeHref } from "@/components/children/portal-link";
import { appliesTo, type FieldAudience, type FieldLevel } from "@/lib/registration-fields";

// Admin child detail (docs/registration-portal-spec.md B): the whole profile --
// every org-wide field whatever its portal access -- guardians, linked events,
// pending parent changes and the portal link tools. Saving pushes the changed
// values into the child's upcoming registration-connected events.
type Field = { key: string; label: string; fieldType: string; options: unknown; active: boolean; portalAccess: "edit" | "approval" | "read" | "hidden"; audience: FieldAudience; level: FieldLevel; profileSection?: string | null };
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

const btn = "rounded-lg border border-mist px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2 disabled:opacity-50";
const date = (d: string | null) => (d ? new Date(d).toLocaleDateString("cs-CZ", { timeZone: "UTC" }) : "—");
const BUILTINS = ["participant_first_name", "participant_last_name", "datum_narozeni"] as const;

export default function ChildDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t, role, roleLoaded } = useTranslations();
  const router = useRouter();
  const confirm = useConfirm();
  // Osoba page (2026-11-29): the picked event context ("" = everything) and the section being edited.
  const [ctxId, setCtxId] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [viewCtx, setViewCtx] = useState<ViewContext>("org");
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
  // Fields dragged on the page → the organization's structure (fields' order / sections, the sections' order).
  async function saveFields(order: { key: string; section: string }[], secOrder: string[]) {
    const struct = structureOf(data!.sections ?? [], t);
    const ordered = [...secOrder.map((k) => struct.find((s) => s.key === k)).filter((s): s is NonNullable<typeof s> => !!s), ...struct.filter((s) => !secOrder.includes(s.key))];
    const ok = await saveFieldOrder(order, ordered, data!.fields);
    await load();
    return ok;
  }
  // The page's layout → the organization's view settings (one source with Pohledy na osobu).
  async function saveLayout(layout: LayoutEntry[]) {
    const ok = await saveViewLayout("org", null, orgViews, viewCtx, layout);
    const d = await fetch("/api/person-view").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (d) setOrgViews(d.orgViews);
    return ok;
  }


  const memberYears = data.participants.filter((p) => p.event.kind === "membership" && p.registrationStatus === "accepted" && p.event.membershipYear).map((p) => p.event.membershipYear!);
  const age = data.dateOfBirth ? calculateAge(data.dateOfBirth) : null;
  const previewHref = `/children/nahled/${data.family ? `f_${data.family.id}` : id}`;
  // The view (tabs): Vše o osobě, Detail v akci, Zdraví, own views; an event-bound view shows the picked event's
  // registration (the first current one when none is picked).
  const view = resolveView(viewCtx, orgViews);
  const sel = ctx ?? (view.base !== "org" ? ((data.contexts ?? []).find((c) => c.current) ?? (data.contexts ?? [])[0] ?? null) : null);
  const templateKeys = new Set(data.fields.map((f) => f.key));

  return (
    <div className="w-full p-4 md:p-8">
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
        {/* The views (2026-11-30, Pole → Pohledy na osobu): the same page, another view. */}
        <nav aria-label={t("person.context")} className="flex flex-wrap gap-1 border-b border-mist">
          {contextList(orgViews).map((c) => (
            <button key={c.id} type="button" onClick={() => setViewCtx(c.id)} className={"-mb-px border-b-2 px-3 py-2 text-[13px] " + (c.id === viewCtx ? "border-ember font-semibold text-ink" : "border-transparent text-ink-secondary hover:text-ink")}>
              {c.label ?? t(`person.ctx.${c.id}`)}
            </button>
          ))}
        </nav>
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

        {!sel && view.base !== "org" && <p className="rounded-lg border border-mist px-3 py-2 text-[13px] text-ink-secondary">{t("person.pickEventHint")}</p>}
        <RegistrationOrNone sel={sel} view={view} templateKeys={templateKeys}>
          {(reg) => (
            <PersonBlocksOrNone childId={id} view={view} onChanged={load}>
              {(per) => {
                const groupOpts = {
                  used: sel ? new Set(sel.used) : null,
                  needs: sel ? Object.fromEntries(sel.missing.map((k) => [k, [sel.eventName]])) : needs,
                  hideUnused: !!sel && !showsBlock(view, "unused"),
                  hiddenFields: view.hiddenFields,
                  hiddenGroups: view.hiddenBlocks.filter((b) => b.startsWith("group:")),
                };
                const groups = showsBlock(view, "groups") ? shownGroupCards(profileFields, data.sections ?? [], groupOpts, t) : [];
                const cards: Record<string, React.ReactNode> = {
                  ...Object.fromEntries(
                    groups.map((g) => [
                      g.id,
                      <ProfileGroups key={g.id} only={g.id.slice(6)} fields={profileFields} sections={data.sections ?? []} values={data.values} calculated={data.calculated} {...groupOpts} canEdit={() => allows(view, "editProfile")} onSave={saveValues} t={t} />,
                    ])
                  ),
                  ...pick(reg, ["registration", "eventAnswers", "healthNotes", "incidents", "medsReported", "medPlans", "parentQuestions"]),
                  ...pick(per, ["changes", "guardians", "personDocuments", "allEvents", "communication", "family", "delete"]),
                  diet: reg.regDiet || per.personDiet ? (
                    <div className="flex flex-col gap-3">
                      {reg.regDiet}
                      {per.personDiet}
                    </div>
                  ) : null,
                };
                const shownIds = new Set(groups.map((g) => g.id));
              const layoutGroups: LayoutGroup[] = groupFields(profileFields.filter((f) => !f.builtin), data.sections ?? [], t)
                .map((g) => ({ id: `group:${g.id}`, title: g.title, fields: g.items.map((f) => ({ key: f.key, label: f.label, hidden: f.portalAccess === "hidden" })) }))
                .filter((g) => shownIds.has(g.id));
              const shown = Object.fromEntries(Object.entries(cards).filter(([k, v]) => v != null && (k.startsWith("group:") || k === "delete" || showsBlock(view, k as never))));
                return <PersonLayout view={view} cards={shown} titles={{ ...Object.fromEntries(groups.map((g) => [g.id, g.title])), ...cardTitles(t) }} canEdit onSave={saveLayout} groups={allows(view, "reorder") ? layoutGroups : []} onSaveFields={saveFields} />;
              }}
            </PersonBlocksOrNone>
          )}
        </RegistrationOrNone>
      </div>
    </div>
  );
}
