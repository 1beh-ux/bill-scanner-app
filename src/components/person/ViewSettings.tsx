"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { BLOCKS, FUNCTIONS, DEFAULTS, columnsOf, contextList, resolveView, type LayoutEntry, type ViewContext, type ViewsSetting } from "@/lib/person-view";
import DragColumns, { moveItem } from "@/components/person/DragColumns";
import FieldOrderPanel from "@/components/person/FieldOrderPanel";
import { groupFields } from "@/components/person/ProfileGroups";

// Pole → Pohledy na osobu (2026-11-30, src/lib/person-view.ts): what the one person page shows and allows in each
// context -- the organization's defaults, or this event's override (only what it changes) -- and own views (e.g.
// "Kuchyně") for the organization or this event. Organization admins.
type Meta = { templates: { key: string; label: string; fieldType: string; options: unknown; level: string | null; profileSection: string | null; portalAccess: string | null }[]; sections: { key: string; label: string }[]; orgViews: ViewsSetting; eventViews: ViewsSetting; isAdmin: boolean };
const btn = "rounded-lg border border-mist px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2 disabled:opacity-50";
const btnPrimary = "rounded-lg bg-ember px-3 py-1.5 text-[13px] font-medium text-white hover:bg-ember-hover disabled:opacity-50";

export default function ViewSettings({ eventId }: { eventId: string | null }) {
  const { t } = useTranslations();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [scope, setScope] = useState<"org" | "event">("org");
  const [ctx, setCtx] = useState<ViewContext>("event");
  const [views, setViews] = useState<{ org: ViewsSetting; event: ViewsSetting }>({ org: {}, event: {} });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [ordering, setOrdering] = useState(false);
  const loadMeta = () =>
    fetch(`/api/person-view${eventId ? `?eventId=${eventId}` : ""}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Meta | null) => d && setMeta(d))
      .catch(() => {});

  useEffect(() => {
    fetch(`/api/person-view${eventId ? `?eventId=${eventId}` : ""}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Meta | null) => {
        if (!d) return;
        setMeta(d);
        setViews({ org: d.orgViews, event: d.eventViews });
      })
      .catch(() => {});
  }, [eventId]);
  if (!meta) return null;
  if (!meta.isAdmin) return <p className="text-[13px] text-ink-secondary">{t("viewSettings.adminOnly")}</p>;

  const mine = scope === "org" ? views.org : views.event;
  // What the context does now at this level: the event sees the organization's settings under its own.
  const effective = resolveView(ctx, views.org, scope === "event" ? views.event : undefined);
  const setList = (k: "hiddenBlocks" | "hiddenFields" | "disabledFunctions", item: string, on: boolean) => {
    const cur = effective[k];
    const next = on ? cur.filter((x) => x !== item) : [...cur, item];
    const level = { ...mine, [ctx]: { ...(mine[ctx] ?? {}), [k]: next } };
    setViews(scope === "org" ? { ...views, org: level } : { ...views, event: level });
    setMessage(null);
  };
  const groups = [{ key: "group:basic", label: t("person.groupBasic") }, { key: "group:detailed", label: t("person.groupDetailed") }, ...meta.sections.map((s) => ({ key: `group:s:${s.key}`, label: s.label })), { key: "group:internal", label: t("person.groupInternal") }];
  // All cards a view can have: each profile section, every block, "Smazat osobu".
  const allCards = [...groups.map((g) => g.key), ...BLOCKS.filter((b) => b !== "groups"), "delete"];
  const layoutCols = columnsOf(effective, allCards);
  const setLayout = (layout: LayoutEntry[]) => {
    const level = { ...mine, [ctx]: { ...(mine[ctx] ?? {}), layout } };
    setViews(scope === "org" ? { ...views, org: level } : { ...views, event: level });
    setMessage(null);
  };
  const cardName = (id: string) => groups.find((g) => g.key === id)?.label ?? (id === "delete" ? t("personDelete.title") : t(`viewSettings.block.${id}`));
  const cardHint = (id: string) => (id.startsWith("group:") ? t("viewSettings.groupHint") : id === "delete" ? t("viewSettings.fnHint.deletePerson") : t(`viewSettings.blockHint.${id}`));
  const overridden = scope === "event" && !!views.event[ctx];
  async function save() {
    setSaving(true);
    const res = await fetch("/api/person-view", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope, eventId, views: mine }) }).catch(() => null);
    setSaving(false);
    setMessage(res?.ok ? t("viewSettings.saved") : t("viewSettings.failed"));
  }
  function addView() {
    const id = `custom:${newName.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "pohled"}` as ViewContext;
    const level = { ...mine, [id]: { label: newName.trim(), base: "event" as const, ...DEFAULTS.event } };
    setViews(scope === "org" ? { ...views, org: level } : { ...views, event: level });
    setCtx(id);
    setNewName("");
  }

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="text-[16px] font-semibold text-ink">{t("viewSettings.title")}</h2>
        <p className="text-[13px] text-ink-secondary">{t("viewSettings.hint")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="text-ink-secondary">{t("viewSettings.scope")}</span>
        <button type="button" onClick={() => setScope("org")} className={scope === "org" ? btnPrimary : btn}>
          {t("viewSettings.scopeOrg")}
        </button>
        {eventId && (
          <button type="button" onClick={() => setScope("event")} className={scope === "event" ? btnPrimary : btn}>
            {t("viewSettings.scopeEvent")}
          </button>
        )}
      </div>
      <nav className="flex flex-wrap gap-1 border-b border-mist">
        {contextList(views.org, scope === "event" ? views.event : undefined).map((c) => (
          <button key={c.id} type="button" onClick={() => setCtx(c.id)} className={"-mb-px border-b-2 px-3 py-2 text-[13px] " + (c.id === ctx ? "border-ember font-medium text-ink" : "border-transparent text-ink-secondary hover:text-ink")}>
            {c.label ?? t(`person.ctx.${c.id}`)}
          </button>
        ))}
        <span className="ml-auto flex items-center gap-1 pb-1">
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={t("viewSettings.newViewPlaceholder")} className="rounded-lg border border-mist bg-paper-2 px-2 py-1 text-[13px]" />
          <button type="button" disabled={!newName.trim()} onClick={addView} className={btn}>
            + {t("viewSettings.newView")}
          </button>
        </span>
      </nav>
      {scope === "event" && (
        <p className="text-[12.5px] text-ink-secondary">
          {overridden ? t("viewSettings.eventOverrides") : t("viewSettings.eventUsesOrg")}{" "}
          {overridden && (
            <button type="button" onClick={() => setViews({ ...views, event: Object.fromEntries(Object.entries(views.event).filter(([k]) => k !== ctx)) })} className="text-ember hover:underline">
              {t("viewSettings.backToOrg")}
            </button>
          )}
        </p>
      )}
      {/* Co se zobrazí (2026-11-30): every card in its column and order -- tick = shown, drag = order / column
          (a dashed box shows where it lands). The same layout the person page edits with "Upravit rozvržení". */}
      {ordering && <FieldOrderPanel fields={meta.templates} sections={meta.sections} onDone={async (ok) => (setOrdering(false), ok && (await loadMeta()))} />}
      <fieldset className="flex flex-col gap-2 rounded-lg border border-mist p-3 text-[13px]">
        <legend className="px-1 text-[12px] font-semibold uppercase tracking-wide text-ink-secondary">{t("viewSettings.blocks")}</legend>
        <p className="text-[12px] text-ink-secondary">{t("viewSettings.layoutHint")}</p>
        <DragColumns
          editing
          className="grid items-start gap-3 md:grid-cols-3"
          lists={layoutCols.map((c, i) => ({
            id: String(i + 1),
            title: <span className="text-[11.5px] font-semibold text-ink-secondary">{t("viewSettings.column", { n: String(i + 1) })}</span>,
            items: c.map((id) => ({
              id,
              node: (
                <label className="flex items-start gap-2 rounded-lg bg-paper px-2 py-1.5">
                  <span aria-hidden="true" className="cursor-grab text-ink-secondary">⠿</span>
                  <input type="checkbox" className="mt-0.5" checked={!effective.hiddenBlocks.includes(id)} onChange={(e) => setList("hiddenBlocks", id, e.target.checked)} />
                  <span className="min-w-0">
                    {cardName(id)}
                    <span className="block text-[11.5px] text-ink-secondary">{cardHint(id)}</span>
                  </span>
                </label>
              ),
            })),
          }))}
          onMove={(id, to, index) => {
            const next = moveItem(layoutCols.map((c, i) => ({ id: String(i + 1), items: c.map((x) => ({ id: x })) })), id, to, index);
            setLayout(next.flatMap((l) => l.items.map((x) => ({ id: x.id, column: Number(l.id) as 1 | 2 | 3 }))));
          }}
        />
      </fieldset>
      <div className="grid gap-4 md:grid-cols-2">
        <fieldset className="flex flex-col gap-1 rounded-lg border border-mist p-3 text-[13px]">
          <legend className="px-1 text-[12px] font-semibold uppercase tracking-wide text-ink-secondary">{t("viewSettings.blocks")}</legend>
          <span className="mt-1 text-[11.5px] font-semibold text-ink-secondary">{t("viewSettings.blocksData")}</span>
          {groups.map((b) => (
            <label key={b.key} className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={!effective.hiddenBlocks.includes(b.key)} onChange={(e) => setList("hiddenBlocks", b.key, e.target.checked)} />
              <span>
                {b.label}
                <span className="block text-[11.5px] text-ink-secondary">{t("viewSettings.groupHint")}</span>
              </span>
            </label>
          ))}
          {(
            [
              ["blocksPerson", ["unused", "guardians", "changes", "personDocuments", "allEvents", "communication"]],
              ["blocksRegistration", ["registration", "eventAnswers"]],
              ["blocksHealth", ["healthNotes", "diet", "incidents", "medsReported", "medPlans", "parentQuestions"]],
            ] as const
          ).map(([title, keys]) => (
            <div key={title} className="flex flex-col gap-1">
              <span className="mt-2 text-[11.5px] font-semibold text-ink-secondary">{t(`viewSettings.${title}`)}</span>
              {keys.map((b) => (
                <label key={b} className="flex items-start gap-2">
                  <input type="checkbox" className="mt-0.5" checked={!effective.hiddenBlocks.includes(b)} onChange={(e) => setList("hiddenBlocks", b, e.target.checked)} />
                  <span>
                    {t(`viewSettings.block.${b}`)}
                    <span className="block text-[11.5px] text-ink-secondary">{t(`viewSettings.blockHint.${b}`)}</span>
                  </span>
                </label>
              ))}
            </div>
          ))}
        </fieldset>
        <fieldset className="flex flex-col gap-1 rounded-lg border border-mist p-3 text-[13px]">
          <legend className="px-1 text-[12px] font-semibold uppercase tracking-wide text-ink-secondary">{t("viewSettings.functions")}</legend>
          {FUNCTIONS.map((f) => (
            <label key={f} className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={!effective.disabledFunctions.includes(f)} onChange={(e) => setList("disabledFunctions", f, e.target.checked)} />
              <span>
                {t(`viewSettings.fn.${f}`)}
                <span className="block text-[11.5px] text-ink-secondary">{t(`viewSettings.fnHint.${f}`)}</span>
              </span>
            </label>
          ))}
          <p className="mt-1 text-[11.5px] text-ink-secondary">{t("viewSettings.modulesHint")}</p>
        </fieldset>
        <fieldset className="flex max-h-[32rem] flex-col gap-1 overflow-auto rounded-lg border border-mist p-3 text-[13px]">
          <legend className="px-1 text-[12px] font-semibold uppercase tracking-wide text-ink-secondary">{t("viewSettings.fields")}</legend>
          <button type="button" onClick={() => setOrdering(true)} className={btn + " mb-1 self-start"}>
            ⇅ {t("person.reorder")}
          </button>
          {groupFields(meta.templates, meta.sections, t).filter((g) => g.items.length).map((g) => (
            <div key={g.id} className="flex flex-col gap-1">
              <span className="mt-2 text-[11.5px] font-semibold text-ink-secondary">{g.title}</span>
              {g.items.map((f) => (
                <label key={f.key} className="flex items-start gap-2">
                  <input type="checkbox" className="mt-0.5" checked={!effective.hiddenFields.includes(f.key)} onChange={(e) => setList("hiddenFields", f.key, e.target.checked)} />
                  <span className="[overflow-wrap:anywhere]">{f.label}</span>
                </label>
              ))}
            </div>
          ))}
        </fieldset>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={save} disabled={saving} className={btnPrimary}>
          {t("common.save")}
        </button>
        {message && <span className="text-[13px] text-ink">{message}</span>}
      </div>
    </section>
  );
}
