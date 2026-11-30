"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { FUNCTIONS, DEFAULTS, contextList, resolveView, type ViewContext, type ViewsSetting } from "@/lib/person-view";

// Pole → Pohledy na osobu (2026-11-30, src/lib/person-view.ts): what the one person page shows and allows in each
// context -- the organization's defaults, or this event's override (only what it changes) -- and own views (e.g.
// "Kuchyně") for the organization or this event. Organization admins.
type Meta = { templates: { key: string; label: string }[]; sections: { key: string; label: string }[]; orgViews: ViewsSetting; eventViews: ViewsSetting; isAdmin: boolean };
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
  const groups = [{ key: "group:basic", label: t("person.groupBasic") }, { key: "group:detailed", label: t("person.groupDetailed") }, ...meta.sections.map((s) => ({ key: `group:s:${s.key}`, label: s.label })), { key: "group:internal", label: t("person.groupInternal") }];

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
      <div className="grid gap-4 md:grid-cols-3">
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
        <fieldset className="flex max-h-[28rem] flex-col gap-1 overflow-auto rounded-lg border border-mist p-3 text-[13px]">
          <legend className="px-1 text-[12px] font-semibold uppercase tracking-wide text-ink-secondary">{t("viewSettings.fields")}</legend>
          {meta.templates.map((f) => (
            <label key={f.key} className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={!effective.hiddenFields.includes(f.key)} onChange={(e) => setList("hiddenFields", f.key, e.target.checked)} />
              <span className="[overflow-wrap:anywhere]">{f.label}</span>
            </label>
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
