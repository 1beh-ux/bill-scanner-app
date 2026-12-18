"use client";

import { toBoolean } from "@/lib/participant-fields";
import { CalcMark } from "@/components/fields/CalcValue";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CreateAdultForm } from "@/components/adults/AdultForm";
import { useTranslations } from "@/lib/i18n";
import { useConfirm } from "@/components/ConfirmDialog";
import PendingChanges, { type PendingChange } from "@/components/children/PendingChanges";
import Families from "@/components/children/Families";
import { copyPortalLink, familyTarget, portalComposeHref } from "@/components/children/portal-link";
import ColumnPicker from "@/components/ColumnPicker";
import { useTableFilter, type FilterCol } from "@/components/TableFilter";

type EventRef = { id: string; name: string; startDate: string; kind: "event" | "membership"; membershipYear: number | null };
type ChildRow = {
  id: string;
  name: string;
  dateOfBirth: string | null;
  isAdult: boolean;
  external?: boolean;
  familyId: string | null;
  // "Neaktivní" since (slice 8 #2); null = active.
  leftAt: string | null;
  family: { name: string } | null;
  hasPortalLink: boolean;
  // The family's link for a family member, else the person's own.
  hasLink: boolean;
  participants: { id: string; registrationStatus: "pending" | "accepted"; event: EventRef }[];
  // The values of the "Ve seznamu Členů" fields (Data.columns).
  columns: Record<string, string>;
  // "+ Filtr podle pole" (2026-11-29): choice fields' values, other fields "1" when filled.
  filterValues?: Record<string, string>;
};
type FilterField = { key: string; label: string; fieldType: string; options: string[] | null };
// One field filter: equals a value (choice / yes-no), or filled / empty. Several = all must hold.
type FieldFilter = { key: string; op: "eq" | "filled" | "empty"; value?: string };
type UnlinkedRow = { id: string; name: string; dateOfBirth: string | null; event: EventRef };
type ColumnDef = { key: string; label: string; calc?: { kind: string; from: string } };
// listColumns (2026-12-18, Sloupce): the columns after the name in order -- "birth" / "events" / "portal" or a field key.
type Data = { filterFields?: FilterField[]; columns: ColumnDef[]; listColumns?: string[]; columnOptions?: ColumnDef[]; children: ChildRow[]; unlinked: UnlinkedRow[]; duplicates: string[][]; pendingChanges: PendingChange[] };

const inputClassSm =
  "rounded-lg border border-mist bg-paper-2 px-2.5 py-1.5 text-[13px] text-ink focus:outline-none focus:ring-1 focus:ring-ember";
const btn = "rounded-lg border border-mist px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2";
const date = (d: string | null) => (d ? new Date(d).toLocaleDateString("cs-CZ", { timeZone: "UTC" }) : "—");
const childLabel = (c: ChildRow) => `${c.name} (${date(c.dateOfBirth)})`;
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// Lidé "Byl na akci" filter value for people with no event registrations at all.
const NO_EVENTS = "__none__";

export default function ChildrenPage() {
  const { t, role, roleLoaded } = useTranslations();
  const router = useRouter();
  // "Přidat dospělého" (a leader / helper, no registration or portal).
  const [addingAdult, setAddingAdult] = useState(false);
  const confirm = useConfirm();
  const [data, setData] = useState<Data | null>(null);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkInput, setLinkInput] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // "Vytvořit rodinu z vybraných": the name being typed (null = closed).
  const [familyName, setFamilyName] = useState<string | null>(null);
  // Lidé (slice 3 A): children stay the default view; adults are members too.
  // 2026-11-29: everybody by default (children, adults, outside the organization).
  const [who, setWho] = useState<"children" | "adults" | "external" | "all">("all");
  // Yearly invitation filters (slice 4 #12); "" = any.
  const [memberYear, setMemberYear] = useState("");
  const [eventId, setEventId] = useState("");
  // "Pozvaní, nepřihlášení na…" (2026-12-18): an event open in the portal and the people it waits for.
  const [openEvents, setOpenEvents] = useState<{ id: string; name: string }[]>([]);
  const [notRegisteredFor, setNotRegisteredFor] = useState("");
  const [notRegistered, setNotRegistered] = useState<Set<string> | null>(null);
  useEffect(() => {
    fetch("/api/people-invited")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setOpenEvents(d.events))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!notRegisteredFor) return;
    fetch(`/api/people-invited?event=${encodeURIComponent(notRegisteredFor)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setNotRegistered(new Set(d?.invited ?? [])))
      .catch(() => setNotRegistered(new Set()));
  }, [notRegisteredFor]);
  const [linkFilter, setLinkFilter] = useState<"" | "yes" | "no">("");
  const [familyFilter, setFamilyFilter] = useState<"" | "yes" | "no">("");
  // Slice 8 #2: the default list hides nobody; inactive people just get a badge.
  const [activeFilter, setActiveFilter] = useState<"" | "active" | "inactive">("");
  // Field filters, remembered per browser (a convenience; nothing breaks without storage).
  const [fieldFilters, setFieldFiltersState] = useState<FieldFilter[]>([]);
  const [addingFilter, setAddingFilter] = useState<string>("");
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem("lide:fieldFilters") ?? "[]");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (Array.isArray(v)) setFieldFiltersState(v.filter((f) => f && typeof f.key === "string"));
    } catch {}
  }, []);
  const setFieldFilters = (next: FieldFilter[]) => {
    setFieldFiltersState(next);
    try {
      localStorage.setItem("lide:fieldFilters", JSON.stringify(next));
    } catch {}
  };

  useEffect(() => {
    if (roleLoaded && role !== "admin") router.replace("/events");
  }, [roleLoaded, role, router]);

  async function load() {
    const res = await fetch("/api/children");
    if (res.ok) setData(await res.json());
  }
  useEffect(() => {
    load();
  }, []);

  async function post(body: object) {
    setBusy(true);
    setMessage(null);
    const res = await fetch("/api/children", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) {
      setMessage(t("children.errorFailed"));
      return null;
    }
    await load();
    return res.json();
  }

  // Only people without any event and without permanent documents are deleted; the rest are skipped.
  async function removeSelected() {
    if (!(await confirm({ message: t("people.deleteConfirm", { count: String(selected.size) }), danger: true }))) return;
    const r = await post({ action: "delete", childIds: [...selected] });
    if (r) {
      setSelected(new Set());
      setMessage(t("people.deleteDone", { deleted: String(r.deleted), skipped: String(r.skipped) }));
    }
  }

  async function seed() {
    const r = await post({ action: "seed" });
    if (r) setMessage(t("children.seedDone", { linked: String(r.linked), created: String(r.created) }));
  }

  async function fillProfiles() {
    const r = await post({ action: "fillProfiles" });
    if (r) setMessage(t("childProfile.fillDone", { count: String(r.filled) }));
  }

  async function copyLink(c: ChildRow) {
    const ok = await copyPortalLink(c.id);
    setMessage(ok ? t("childProfile.linkCopied", { name: c.name }) : t("children.errorFailed"));
    if (ok && !c.hasPortalLink) load();
  }

  // A new link kills the old one (and every device's birth-date cookie) at once.
  async function newLink(c: ChildRow) {
    if (!(await confirm({ message: t("childProfile.newLinkConfirm"), danger: true }))) return;
    const res = await fetch(`/api/children/${c.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "token", regenerate: true }) });
    setMessage(res.ok ? t("childProfile.newLinkDone") : t("children.errorFailed"));
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function merge(keep: ChildRow, others: ChildRow[]) {
    const ok = await confirm({ message: t("children.mergeConfirm", { name: childLabel(keep), count: String(others.length) }) });
    if (ok) await post({ action: "merge", keepId: keep.id, mergeIds: others.map((c) => c.id) });
  }

  async function link(p: UnlinkedRow) {
    const label = linkInput[p.id] ?? "";
    const child = data?.children.find((c) => childLabel(c) === label);
    if (!child) {
      setMessage(t("children.pickFromList"));
      return;
    }
    await post({ action: "link", participantId: p.id, childId: child.id });
  }

  const byId = useMemo(() => new Map((data?.children ?? []).map((c) => [c.id, c])), [data]);
  const filterFieldOf = (key: string) => data?.filterFields?.find((f) => f.key === key);
  const isYesNo = (key: string) => ["boolean", "consent"].includes(filterFieldOf(key)?.fieldType ?? "");
  // The value choices of a field: Ano / Ne, its options (or the values people have), filled / empty.
  const choicesOf = (key: string): { label: string; filter: FieldFilter }[] => {
    const f = filterFieldOf(key);
    if (!f) return [];
    const values = isYesNo(key)
      ? [{ label: t("common.yes"), filter: { key, op: "eq" as const, value: "true" } }, { label: t("common.no"), filter: { key, op: "eq" as const, value: "false" } }]
      : ["select", "multi"].includes(f.fieldType)
        ? [...new Set([...(f.options ?? []), ...(data?.children ?? []).map((c) => c.filterValues?.[key] ?? "").filter(Boolean)])].map((v) => ({ label: v, filter: { key, op: "eq" as const, value: v } }))
        : [];
    return [...values, { label: t("people.fieldFilled"), filter: { key, op: "filled" } }, { label: t("people.fieldEmpty"), filter: { key, op: "empty" } }];
  };
  const filterLabel = (f: FieldFilter) => {
    const field = filterFieldOf(f.key)?.label ?? f.key;
    return f.op === "filled" ? `${field}: ${t("people.fieldFilled")}` : f.op === "empty" ? `${field}: ${t("people.fieldEmpty")}` : `${field} = ${isYesNo(f.key) ? (f.value === "true" ? t("common.yes") : t("common.no")) : f.value}`;
  };
  const q = fold(query.trim());
  const match = (name: string) => !q || fold(name).includes(q);
  const yesNo = (filter: "" | "yes" | "no", value: boolean) => !filter || value === (filter === "yes");
  const listed = (data?.children ?? []).filter(
    (c) =>
      match(c.name) &&
      // Adults = the organization's own; "mimo organizaci" = adults from outside it (2026-10-29).
      (who === "all" || (who === "children" ? !c.isAdult : who === "adults" ? c.isAdult && !c.external : c.isAdult && !!c.external)) &&
      (!memberYear || c.participants.some((p) => p.event.kind === "membership" && p.registrationStatus === "accepted" && String(p.event.membershipYear) === memberYear)) &&
      (!eventId || (eventId === NO_EVENTS ? c.participants.length === 0 : c.participants.some((p) => p.event.id === eventId))) &&
      (!notRegisteredFor || !!notRegistered?.has(c.id)) &&
      yesNo(linkFilter, c.hasLink) &&
      yesNo(familyFilter, !!c.familyId) &&
      (!activeFilter || !c.leftAt === (activeFilter === "active")) &&
      fieldFilters.every((f) => {
        const v = c.filterValues?.[f.key] ?? "";
        if (f.op === "filled") return !!v;
        if (f.op === "empty") return !v;
        return isYesNo(f.key) ? (toBoolean(v, null) === "true") === (f.value === "true") : v === f.value;
      })
  );
  // Sort + filter per column (2026-12-18): the same as Účastníci / Zdraví / Objednávky.
  const fieldText = (c: ChildRow, key: string) => (c.columns[key] === "true" ? "Ano" : c.columns[key] === "false" ? "Ne" : c.columns[key] || "—");
  const eventsText = (c: ChildRow) => c.participants.map((p) => (p.event.kind === "membership" ? t("children.membershipChip", { year: String(p.event.membershipYear ?? "?") }) : p.event.name)).join(", ") || "—";
  const portalText = (c: ChildRow) => (c.family ? t("families.memberOf", { name: c.family.name }) : c.hasPortalLink ? t("people.hasLink") : t("people.noLink"));
  const filterCols: FilterCol<ChildRow>[] = [
    { key: "name", text: (c) => c.name },
    { key: "birth", text: (c) => date(c.dateOfBirth), sort: (c) => c.dateOfBirth },
    { key: "events", text: eventsText, sort: (c) => c.participants.length },
    { key: "portal", text: portalText },
    ...(data?.columnOptions ?? data?.columns ?? []).map((col) => ({ key: `f:${col.key}`, text: (c: ChildRow) => fieldText(c, col.key) })),
  ];
  const table = useTableFilter(listed, filterCols, "lideListFilter", t);
  const rows = table.rows;
  const shownKeys = data?.listColumns ?? ["birth", ...(data?.columns ?? []).map((c) => c.key), "events", "portal"];
  const ownLabel: Record<string, string> = { birth: t("children.colBirth"), events: t("children.colEvents"), portal: t("childProfile.colPortal") };
  const colDef = (k: string) => (data?.columnOptions ?? data?.columns ?? []).find((c) => c.key === k);
  const shownCols = shownKeys.filter((k) => ownLabel[k] || colDef(k));

  // Filter choices from the people's own registrations.
  const allEvents = [...new Map((data?.children ?? []).flatMap((c) => c.participants.map((p) => [p.event.id, p.event] as const))).values()].sort((a, b) => b.startDate.localeCompare(a.startDate));
  const memberYears = [...new Set(allEvents.flatMap((e) => (e.kind === "membership" && e.membershipYear ? [e.membershipYear] : [])))].sort((a, b) => b - a);
  // "Poslat odkaz": one e-mail per family (its link), people without a family their own.
  // Inactive people (slice 8 #2) are skipped -- the button says how many.
  const selectedPeople = (data?.children ?? []).filter((c) => selected.has(c.id));
  async function createFamily() {
    if (!familyName?.trim()) return;
    // People already in a family move into the new one -- asked first.
    const inFamily = selectedPeople.filter((c) => c.familyId);
    if (inFamily.length && !(await confirm({ message: t("families.moveConfirm", { names: inFamily.map((c) => `${c.name} (${c.family?.name ?? ""})`).join(", ") }) }))) return;
    setBusy(true);
    const res = await fetch("/api/families", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create", name: familyName.trim(), childIds: selectedPeople.map((c) => c.id), move: true }) }).catch(() => null);
    setBusy(false);
    setMessage(res?.ok ? t("families.created", { name: familyName.trim() }) : t("children.errorFailed"));
    if (res?.ok) {
      setFamilyName(null);
      setSelected(new Set());
      load();
    }
  }
  const inactiveSelected = selectedPeople.filter((c) => c.leftAt).length;
  const sendTargets = [...new Set(selectedPeople.filter((c) => !c.leftAt).map((c) => (c.familyId ? familyTarget(c.familyId) : c.id)))];

  if (!roleLoaded || role !== "admin") return null;

  const eventChip = (p: ChildRow["participants"][number]) => {
    const membership = p.event.kind === "membership";
    const accepted = p.registrationStatus === "accepted";
    return (
      <span
        key={p.id}
        className={
          "mr-1 mb-1 inline-block rounded px-1.5 py-0.5 text-[12px] " +
          (membership ? (accepted ? "bg-pine-bg text-pine" : "bg-ember/15 text-ink") : "bg-paper-2 text-ink-secondary")
        }
      >
        {membership ? t("children.membershipChip", { year: String(p.event.membershipYear ?? "?") }) : p.event.name}
        {membership && !accepted && ` (${t("children.pending")})`}
        <button
          type="button"
          title={t("children.unlink")}
          aria-label={t("children.unlink")}
          disabled={busy}
          onClick={async () => {
            if (await confirm({ message: t("children.unlinkConfirm", { event: p.event.name }) })) post({ action: "link", participantId: p.id, childId: null });
          }}
          className="ml-1 text-ink-secondary hover:text-red-600"
        >
          ×
        </button>
      </span>
    );
  };

  return (
    <div className="mx-auto max-w-5xl p-4 md:p-8">
      <h1 className="mb-2 text-[22px] font-semibold text-ink">{t("children.title")}</h1>
      <p className="mb-4 max-w-2xl text-[13px] text-ink-secondary">
        {t("children.intro")}{" "}
        <Link href="/templates?tab=participants" className="whitespace-nowrap text-ember hover:underline">
          {t("people.portalFieldsLink")}
        </Link>
      </p>

      {addingAdult && (
        <div className="mb-6">
          <CreateAdultForm
            onCancel={() => setAddingAdult(false)}
            submit={async (adult) => {
              const res = await fetch("/api/children", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "createAdult", adult }) }).catch(() => null);
              if (!res?.ok) return false;
              const { id } = await res.json();
              router.push(`/children/${id}`);
              return true;
            }}
          />
        </div>
      )}
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <button onClick={seed} disabled={busy} className="rounded-lg bg-ember px-4 py-2 text-[14px] font-medium text-white hover:bg-ember-hover disabled:opacity-50">
          {t("children.seedButton")}
        </button>
        <button onClick={fillProfiles} disabled={busy} title={t("childProfile.fillHint")} className={btn}>
          {t("childProfile.fillButton")}
        </button>
        <button onClick={() => setAddingAdult(!addingAdult)} className={btn}>
          + {t("adults.createButton")}
        </button>
        <input type="search" placeholder={t("children.search")} value={query} onChange={(e) => setQuery(e.target.value)} className={inputClassSm} />
        <select value={who} onChange={(e) => setWho(e.target.value as typeof who)} aria-label={t("people.filter")} className={inputClassSm}>
          <option value="children">{t("people.filterChildren")}</option>
          <option value="adults">{t("people.filterAdults")}</option>
          <option value="external">{t("people.filterExternal")}</option>
          <option value="all">{t("people.filterAll")}</option>
        </select>
        <select value={memberYear} onChange={(e) => setMemberYear(e.target.value)} aria-label={t("people.filterMemberYear")} className={inputClassSm}>
          <option value="">{t("people.filterMemberYear")}</option>
          {memberYears.map((y) => (
            <option key={y} value={String(y)}>
              {t("people.memberInYear", { year: String(y) })}
            </option>
          ))}
        </select>
        <select value={eventId} onChange={(e) => setEventId(e.target.value)} aria-label={t("people.filterEvent")} className={inputClassSm + " max-w-56"}>
          <option value="">{t("people.filterEvent")}</option>
          <option value={NO_EVENTS}>{t("people.noEvents")}</option>
          {allEvents.map((e) => (
            <option key={e.id} value={e.id}>
              {e.kind === "membership" ? t("children.membershipChip", { year: String(e.membershipYear ?? "?") }) : e.name}
            </option>
          ))}
        </select>
        {openEvents.length > 0 && (
          <select
            value={notRegisteredFor}
            onChange={(e) => {
              setNotRegistered(null);
              setNotRegisteredFor(e.target.value);
            }}
            aria-label={t("people.filterNotRegistered")}
            title={t("people.filterNotRegisteredHint")}
            className={inputClassSm + " max-w-64"}
          >
            <option value="">{t("people.filterNotRegistered")}</option>
            {openEvents.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        )}
        <select value={linkFilter} onChange={(e) => setLinkFilter(e.target.value as typeof linkFilter)} aria-label={t("people.filterLink")} className={inputClassSm}>
          <option value="">{t("people.filterLink")}</option>
          <option value="yes">{t("people.hasLink")}</option>
          <option value="no">{t("people.noLink")}</option>
        </select>
        <select value={familyFilter} onChange={(e) => setFamilyFilter(e.target.value as typeof familyFilter)} aria-label={t("people.filterFamily")} className={inputClassSm}>
          <option value="">{t("people.filterFamily")}</option>
          <option value="yes">{t("people.inFamily")}</option>
          <option value="no">{t("people.noFamily")}</option>
        </select>
        <select value={activeFilter} onChange={(e) => setActiveFilter(e.target.value as typeof activeFilter)} aria-label={t("people.filterActive")} className={inputClassSm}>
          <option value="">{t("people.filterActive")}</option>
          <option value="active">{t("people.active")}</option>
          <option value="inactive">{t("people.inactive")}</option>
        </select>
        {/* Field filters (2026-11-29): chips; all must hold. */}
        {fieldFilters.map((f, i) => (
          <span key={`${f.key}-${i}`} className="inline-flex items-center gap-1 rounded-full bg-ember/15 px-2.5 py-1 text-[12.5px] font-medium text-ink">
            {filterLabel(f)}
            <button type="button" aria-label={t("people.removeFilter")} onClick={() => setFieldFilters(fieldFilters.filter((_, j) => j !== i))} className="px-0.5 text-ink-secondary hover:text-ink">
              ×
            </button>
          </span>
        ))}
        {data?.filterFields && data.filterFields.length > 0 && (
          <span className="inline-flex items-center gap-1">
            <select value={addingFilter} onChange={(e) => setAddingFilter(e.target.value)} aria-label={t("people.addFieldFilter")} className={inputClassSm}>
              <option value="">+ {t("people.addFieldFilter")}</option>
              {data.filterFields.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
            {addingFilter && (
              <select
                value=""
                aria-label={t("people.fieldFilterValue")}
                onChange={(e) => {
                  const c = choicesOf(addingFilter)[Number(e.target.value)];
                  if (c) setFieldFilters([...fieldFilters, c.filter]);
                  setAddingFilter("");
                }}
                className={inputClassSm}
              >
                <option value="">{t("people.fieldFilterValue")}</option>
                {choicesOf(addingFilter).map((c, i) => (
                  <option key={i} value={i}>
                    {c.label}
                  </option>
                ))}
              </select>
            )}
          </span>
        )}
      </div>
      {message && <p className="mb-4 text-[13px] text-ink">{message}</p>}

      {!data ? (
        <p className="text-[14px] text-ink-secondary">{t("common.loading")}</p>
      ) : (
        <div className="flex flex-col gap-8">
          <PendingChanges changes={data.pendingChanges} showChild onDecided={load} />
          {data.duplicates.length > 0 && (
            <section>
              <h2 className="mb-1 text-[15px] font-semibold text-ink">{t("children.duplicatesTitle")}</h2>
              <p className="mb-2 text-[12.5px] text-ink-secondary">{t("children.duplicatesHint")}</p>
              {data.duplicates
                .map((ids) => ids.map((id) => byId.get(id)!).filter(Boolean))
                .filter((group) => group.some((c) => match(c.name)))
                .map((group) => (
                  <div key={group[0].id} className="mb-2 rounded-lg border border-mist p-2">
                    {group.map((c) => (
                      <div key={c.id} className="flex flex-wrap items-center gap-2 py-1">
                        <span className="min-w-48 text-[14px] text-ink">{childLabel(c)}</span>
                        <span className="flex-1">{c.participants.map(eventChip)}</span>
                        <button disabled={busy} onClick={() => merge(c, group.filter((o) => o.id !== c.id))} className={btn}>
                          {t("children.keepThis")}
                        </button>
                      </div>
                    ))}
                  </div>
                ))}
            </section>
          )}

          {data.unlinked.length > 0 && (
            <section>
              <h2 className="mb-1 text-[15px] font-semibold text-ink">{t("children.unlinkedTitle", { count: String(data.unlinked.length) })}</h2>
              <p className="mb-2 text-[12.5px] text-ink-secondary">{t("children.unlinkedHint")}</p>
              <datalist id="children-list">
                {data.children.map((c) => (
                  <option key={c.id} value={childLabel(c)} />
                ))}
              </datalist>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse">
                  <tbody>
                    {data.unlinked
                      .filter((p) => match(p.name))
                      .map((p) => (
                        <tr key={p.id} className="border-b border-mist/60">
                          <td className="p-2 text-[14px] text-ink">{p.name}</td>
                          <td className="p-2 text-[13px] text-ink-secondary">{date(p.dateOfBirth)}</td>
                          <td className="p-2 text-[13px] text-ink-secondary">{p.event.name}</td>
                          <td className="whitespace-nowrap p-2">
                            <input
                              list="children-list"
                              placeholder={t("children.linkPlaceholder")}
                              value={linkInput[p.id] ?? ""}
                              onChange={(e) => setLinkInput({ ...linkInput, [p.id]: e.target.value })}
                              className={inputClassSm + " mr-2 w-56"}
                            />
                            <button disabled={busy} onClick={() => link(p)} className={btn + " mr-2"}>
                              {t("children.link")}
                            </button>
                            <button disabled={busy} onClick={() => post({ action: "link", participantId: p.id, childId: "new" })} className={btn}>
                              {t("children.newChild")}
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <Families people={data.children} match={match} onChanged={load} searching={query.trim().length > 0} />

          <section>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-ink">{t("children.listTitle", { count: String(rows.length) })}</h2>
              {table.active > 0 && (
                <button type="button" onClick={table.clear} className="text-[13px] text-ember hover:underline">
                  {t("healthPage.clearFilters", { n: String(table.active) })}
                </button>
              )}
              <ColumnPicker
                options={[...Object.entries(ownLabel).map(([key, label]) => ({ key, label })), ...(data.columnOptions ?? data.columns).map((c) => ({ key: c.key, label: c.label }))]}
                shown={shownCols}
                labels={{
                  button: t("participantsPage.columnsButton"),
                  title: t("participantsPage.columnsPickerTitle"),
                  dragHint: t("participantsPage.columnsDragHint"),
                  notShown: t("participantsPage.columnsNotShown"),
                  reset: t("tickets.columnsReset"),
                }}
                onSave={async (keys) => {
                  await fetch("/api/people-list-columns", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keys }) });
                  await load();
                }}
                onReset={async () => {
                  await fetch("/api/people-list-columns", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keys: null }) });
                  await load();
                }}
              />
              {selected.size > 0 && (
                <button onClick={removeSelected} disabled={busy} title={t("people.deleteHint")} className={btn + " text-red-600"}>
                  {t("people.deleteSelected", { count: String(selected.size) })}
                </button>
              )}
              {/* A family by hand (2026-12-01): from the ticked people. */}
              {selected.size > 1 && familyName === null && (
                <button onClick={() => setFamilyName(t("families.defaultName", { surname: (selectedPeople.find((c) => c.isAdult) ?? selectedPeople[0])?.name.trim().split(/\s+/).pop() ?? "" }))} disabled={busy} className={btn}>
                  {t("families.createFromSelected", { count: String(selected.size) })}
                </button>
              )}
              {familyName !== null && (
                <span className="flex flex-wrap items-center gap-2">
                  <input value={familyName} onChange={(e) => setFamilyName(e.target.value)} aria-label={t("families.name")} className={inputClassSm} />
                  <button onClick={createFamily} disabled={busy || !familyName.trim()} className={btn}>
                    {t("families.create")}
                  </button>
                  <button onClick={() => setFamilyName(null)} className={btn}>
                    {t("common.cancel")}
                  </button>
                </span>
              )}
              {sendTargets.length > 0 && (
                <button onClick={() => router.push(portalComposeHref(sendTargets))} title={t("people.sendLinkHint")} className={btn}>
                  {t("people.sendLinkSelected", { count: String(selected.size - inactiveSelected), targets: String(sendTargets.length) })}
                  {inactiveSelected > 0 && ` · ${t("people.inactiveSkipped", { count: String(inactiveSelected) })}`}
                </button>
              )}
            </div>
            {rows.length === 0 ? (
              <p className="text-[13px] text-ink-secondary">{t("children.empty")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse">
                  <thead>
                    <tr className="border-b border-mist text-left">
                      <th className="w-8 p-2">
                        <input
                          type="checkbox"
                          aria-label={t("childProfile.selectAll")}
                          checked={selected.size > 0 && rows.every((c) => selected.has(c.id))}
                          onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((c) => c.id)) : new Set())}
                        />
                      </th>
                      <th className="p-2 text-[12px] font-medium text-ink-secondary">{table.header("name", t("common.name"))}</th>
                      {shownCols.map((k) => {
                        const col = colDef(k);
                        return (
                          <th key={k} className="p-2 text-[12px] font-medium text-ink-secondary">
                            {ownLabel[k] ? table.header(k, ownLabel[k]) : table.header(`f:${k}`, col!.label)}
                            {col?.calc && <CalcMark info={col.calc} t={t} />}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                        <tr key={c.id} className="border-b border-mist/60 align-top">
                          <td className="p-2">
                            <input type="checkbox" aria-label={c.name} checked={selected.has(c.id)} onChange={() => toggleSelected(c.id)} />
                          </td>
                          <td className="p-2 text-[14px]">
                            <Link href={`/children/${c.id}`} className="text-ink underline hover:text-ember">
                              {c.name}
                            </Link>
                            {c.isAdult && <span className="ml-1.5 rounded bg-paper-2 px-1.5 py-0.5 text-[11px] text-ink-secondary">{t(c.external ? "people.externalBadge" : "people.adult")}</span>}
                            {c.leftAt && <span className="ml-1.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-700">{t("people.inactive")}</span>}
                          </td>
                          {shownCols.map((k) =>
                            k === "birth" ? (
                              <td key={k} className="p-2 text-[13px] text-ink-secondary">{date(c.dateOfBirth)}</td>
                            ) : k === "events" ? (
                              <td key={k} className="p-2">{c.participants.map(eventChip)}</td>
                            ) : k === "portal" ? (
                              <td key={k} className="whitespace-nowrap p-2 text-[13px]">
                            {/* In a family the link tools are the family's (Rodiny above). */}
                            {c.family ? (
                              <span className="text-ink-secondary">{t("families.memberOf", { name: c.family.name })}</span>
                            ) : (
                            <>
                            <button onClick={() => copyLink(c)} className="text-ember hover:underline">
                              {t("childProfile.copyLink")}
                            </button>
                            {c.hasPortalLink && (
                              <button onClick={() => newLink(c)} disabled={busy} className="ml-3 text-ink-secondary hover:text-ink">
                                {t("childProfile.newLink")}
                              </button>
                            )}
                            {!c.leftAt && (
                              <button onClick={() => router.push(portalComposeHref([c.id]))} className="ml-3 text-ink-secondary hover:text-ink">
                                {t("childProfile.sendLinkShort")}
                              </button>
                            )}
                            </>
                            )}
                          </td>
                            ) : (
                              <td key={k} className="p-2 text-[13px] text-ink [overflow-wrap:anywhere]">{fieldText(c, k)}</td>
                            )
                          )}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
