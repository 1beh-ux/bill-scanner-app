"use client";

import { useState } from "react";
import ProfileFieldInput from "@/components/person/ProfileFieldInput";
import CalcValue, { CalcMark, type CalcInfo } from "@/components/fields/CalcValue";
import { formatFieldValue } from "@/lib/participant-fields";

// The person's fields in the sections and order parents see (one order for everything, 2026-11-30): Základní,
// Podrobné, the organization's own sections, then Interní (hidden from parents). Used by every context of the one
// person page. `used` = the fields the context's event uses (null = no event: everything counts); `needs` = for an
// empty field, the events that need it ("chybí – potřebuje Tábor 2027"); hidden fields / unused ones per the view.
// Editing per section (✎); reordering (admin, Lidé) moves fields / sections and saves to the field settings.
export type GField = { key: string; label: string; fieldType: string; options: unknown; level?: string | null; profileSection?: string | null; portalAccess?: string | null; builtin?: boolean };
type T = (key: string, vars?: Record<string, string>) => string;
type Group = { id: string; title: string; note?: string; custom?: boolean; items: GField[] };

const inputClass = "w-full rounded-lg border border-mist bg-paper-2 px-3 py-2 text-[14px] text-ink focus:outline-none focus:ring-1 focus:ring-ember";
const btn = "rounded-lg border border-mist px-2.5 py-1 text-[12.5px] text-ink hover:bg-paper-2 disabled:opacity-50";
const btnPrimary = "rounded-lg bg-ember px-3 py-1.5 text-[13px] font-medium text-white hover:bg-ember-hover disabled:opacity-50";

export type StructSection = { key: string; label: string; level?: "basic" | "detailed"; builtin?: boolean };
/** The structure in order (2026-11-30): Základní, Podrobné and the own sections, as the organization set them.
 *  A list without Základní / Podrobné (older data) gets them first. */
export function structureOf(sections: StructSection[], t: T): StructSection[] {
  if (sections.some((s) => s.key === "basic")) return sections;
  return [{ key: "basic", label: t("person.groupBasic"), level: "basic", builtin: true }, { key: "detailed", label: t("person.groupDetailed"), level: "detailed", builtin: true }, ...sections];
}
/** The fields by section: a field in its own section, else Základní / Podrobné by its level. A field hidden from
 *  parents stays in its section (marked) -- visibility isn't a category. */
export function groupFields(fields: GField[], sections: StructSection[], t: T): Group[] {
  const struct = structureOf(sections, t);
  const own = (f: GField) => !!f.profileSection && struct.some((s) => !s.builtin && s.key === f.profileSection);
  return struct.map((s) => ({
    id: s.builtin ? s.key : `s:${s.key}`,
    title: s.label,
    custom: !s.builtin,
    items: fields.filter((f) => (s.builtin ? !own(f) && (f.level === "detailed" ? "detailed" : "basic") === s.key : f.profileSection === s.key)),
  }));
}

/** The section cards a person shows (the same rules as ProfileGroups): ids "group:<id>" with their titles. */
export function shownGroupCards(fields: GField[], sections: StructSection[], o: { used: Set<string> | null; needs: Record<string, string[]>; hideUnused: boolean; hiddenFields: string[]; hiddenGroups: string[] }, t: T): { id: string; title: string }[] {
  const visible = (f: GField) => !o.hiddenFields.includes(f.key) && (!o.hideUnused || !o.used || o.used.has(f.key) || f.builtin || (o.needs[f.key]?.length ?? 0) > 0);
  return groupFields(fields.filter(visible), sections, t)
    .filter((g) => g.items.length && !o.hiddenGroups.includes(`group:${g.id}`))
    .map((g) => ({ id: `group:${g.id}`, title: g.title }));
}

export default function ProfileGroups(props: {
  fields: GField[];
  sections: StructSection[];
  values: Record<string, string>;
  calculated?: Record<string, CalcInfo & { value: string }>;
  used: Set<string> | null;
  needs: Record<string, string[]>;
  eventName?: string;
  hideUnused: boolean;
  hiddenFields: string[];
  hiddenGroups: string[];
  canEdit: (key: string) => boolean;
  onSave: (values: Record<string, string>) => Promise<boolean>;
  reorder?: { onSaveOrder: (order: { key: string; section: string | null; level: "basic" | "detailed" }[], sectionOrder: string[]) => Promise<boolean> };
  // All fields in one box with this title (e.g. "Jen pro tuto akci"), instead of the sections.
  singleTitle?: string;
  // Just this section ("basic", "s:<key>"...): each section is its own card on the page (2026-11-30).
  only?: string;
  t: T;
}) {
  const { fields, sections, values, calculated, used, needs, t } = props;
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  // Reorder mode: a working copy of the order (fields with their place) and of the sections.
  const [order, setOrder] = useState<GField[] | null>(null);
  const [secOrder, setSecOrder] = useState<{ key: string; label: string }[] | null>(null);

  const list = order ?? fields;
  const secs = secOrder ?? sections;
  const visible = (f: GField) => !props.hiddenFields.includes(f.key) && (!props.hideUnused || !used || used.has(f.key) || f.builtin || (needs[f.key]?.length ?? 0) > 0);
  const groups = (props.singleTitle ? [{ id: "single", title: props.singleTitle, items: list.filter(visible) }] : groupFields(list.filter((f) => order || visible(f)), secs, t)).filter((g) => (order ? g.id !== "internal" || g.items.length : g.items.length) && !props.hiddenGroups.includes(`group:${g.id}`) && (!props.only || g.id === props.only));

  async function save() {
    setSaving(true);
    const ok = await props.onSave(draft);
    setSaving(false);
    if (ok) setEditing(null);
  }
  const move = (key: string, d: -1 | 1) => {
    if (!order) return;
    const g = groups.find((x) => x.items.some((f) => f.key === key));
    if (!g) return;
    const i = g.items.findIndex((f) => f.key === key);
    const other = g.items[i + d];
    if (!other) return;
    const a = order.findIndex((f) => f.key === key);
    const b = order.findIndex((f) => f.key === other.key);
    const next = [...order];
    [next[a], next[b]] = [next[b], next[a]];
    setOrder(next);
  };
  const moveTo = (key: string, target: string) =>
    order && setOrder(order.map((f) => (f.key !== key ? f : target === "basic" || target === "detailed" ? { ...f, level: target, profileSection: null } : { ...f, profileSection: target.slice(2) })));
  const moveSection = (key: string, d: -1 | 1) => {
    if (!secOrder) return;
    const i = secOrder.findIndex((s) => s.key === key);
    const j = i + d;
    if (j < 0 || j >= secOrder.length) return;
    const next = [...secOrder];
    [next[i], next[j]] = [next[j], next[i]];
    setSecOrder(next);
  };
  async function saveOrder() {
    if (!order || !secOrder || !props.reorder) return;
    setSaving(true);
    const ok = await props.reorder.onSaveOrder(
      order.filter((f) => !f.builtin).map((f) => ({ key: f.key, section: f.profileSection && secOrder.some((s) => s.key === f.profileSection) ? f.profileSection : null, level: f.level === "detailed" ? "detailed" : "basic" })),
      secOrder.map((s) => s.key)
    );
    setSaving(false);
    if (ok) {
      setOrder(null);
      setSecOrder(null);
    }
  }

  return (
    <section className="flex flex-col gap-3">
      {props.reorder && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {order ? (
            <>
              <span className="mr-auto text-[12.5px] text-ink-secondary">{t("person.reorderHint")}</span>
              <button type="button" onClick={saveOrder} disabled={saving} className={btnPrimary}>
                {t("person.saveOrder")}
              </button>
              <button type="button" onClick={() => (setOrder(null), setSecOrder(null))} className={btn}>
                {t("common.cancel")}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => (setOrder([...fields]), setSecOrder([...sections]), setEditing(null))} className={btn}>
              ⇅ {t("person.reorder")}
            </button>
          )}
        </div>
      )}
      {groups.map((g) => {
        const edit = editing === g.id;
        const editableHere = g.items.some((f) => props.canEdit(f.key) && !calculated?.[f.key]);
        return (
          <div key={g.id} className="rounded-lg border border-mist bg-paper p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-[12.5px] font-semibold uppercase tracking-wide text-ink-secondary">
                {g.title}
                {g.note && <span className="ml-1 font-normal normal-case tracking-normal">· {g.note}</span>}
              </h3>
              {order && g.custom && (
                <span className="flex gap-1">
                  <button type="button" aria-label="↑" onClick={() => moveSection(g.id.slice(2), -1)} className={btn}>↑</button>
                  <button type="button" aria-label="↓" onClick={() => moveSection(g.id.slice(2), 1)} className={btn}>↓</button>
                </span>
              )}
              {!order && !edit && editableHere && (
                <button
                  type="button"
                  onClick={() => (setDraft(Object.fromEntries(g.items.map((f) => [f.key, values[f.key] ?? ""]))), setEditing(g.id))}
                  className="rounded-lg border border-mist px-2 py-0.5 text-[12px] text-ink-secondary hover:bg-paper-2 hover:text-ink"
                >
                  ✎ {t("person.editSection")}
                </button>
              )}
            </div>
            <div className={edit || order ? "flex flex-col gap-2" : "grid gap-x-4 gap-y-2 sm:grid-cols-2"}>
              {g.items.map((f) => {
                const isUsed = !used || used.has(f.key) || !!f.builtin;
                const empty = !(values[f.key] ?? "").trim() && !calculated?.[f.key]?.value;
                const need = empty ? (needs[f.key] ?? []) : [];
                const calc = calculated?.[f.key];
                if (order) {
                  return (
                    <div key={f.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-mist px-2 py-1 text-[13px]">
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{f.label}</span>
                      {!f.builtin && g.id !== "internal" && (
                        <>
                          <button type="button" aria-label="↑" onClick={() => move(f.key, -1)} className={btn}>↑</button>
                          <button type="button" aria-label="↓" onClick={() => move(f.key, 1)} className={btn}>↓</button>
                          <select aria-label={t("person.moveToSection")} value={g.id} onChange={(e) => moveTo(f.key, e.target.value)} className="rounded-lg border border-mist bg-paper-2 px-1.5 py-1 text-[12px]">
                            <option value="basic">{t("person.groupBasic")}</option>
                            <option value="detailed">{t("person.groupDetailed")}</option>
                            {secs.map((s) => (
                              <option key={s.key} value={`s:${s.key}`}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                    </div>
                  );
                }
                if (edit && !calc && props.canEdit(f.key)) {
                  return <ProfileFieldInput key={f.key} field={f} value={draft[f.key] ?? ""} onChange={(v) => setDraft((d) => ({ ...d, [f.key]: v }))} t={t} />;
                }
                if (edit && calc) return <CalcValue key={f.key} label={f.label} value={calc.value} info={calc} t={t} />;
                return (
                  <div key={f.key} className={"min-w-0 rounded-lg px-2 py-1 " + (need.length && used ? "border border-amber-500/70 bg-amber-500/10" : "") + (isUsed ? "" : " opacity-45")}>
                    <div className="flex items-start gap-1.5 text-[12px] text-ink-secondary">
                      {used && <span aria-hidden="true" className={"mt-1 inline-block h-2 w-2 shrink-0 rounded-full " + (isUsed ? "bg-ember" : "border border-ink-secondary/50")} />}
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{f.label}</span>
                      {calc && <CalcMark info={calc} t={t} />}
                      {f.portalAccess && <span className={"shrink-0 text-[10.5px]" + (f.portalAccess === "hidden" ? " italic" : "")}>{f.portalAccess === "hidden" ? t("person.parentsDontSee") : t(`portalAccess.${f.portalAccess}`)}</span>}
                    </div>
                    <div className="text-[14px] text-ink [overflow-wrap:anywhere]">{calc ? calc.value || "—" : formatFieldValue(values[f.key], f.fieldType as never, f.options)}</div>
                    {need.length > 0 && <div className="text-[11.5px] text-amber-700">{t("person.neededBy", { events: need.join(", ") })}</div>}
                    {empty && !need.length && !used && <div className="text-[11.5px] text-ink-secondary">{t("person.notNeeded")}</div>}
                  </div>
                );
              })}
            </div>
            {edit && (
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={save} disabled={saving} className={btnPrimary}>
                  {saving ? t("common.loading") : t("common.save")}
                </button>
                <button type="button" onClick={() => setEditing(null)} className={btn}>
                  {t("common.cancel")}
                </button>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

export { inputClass as profileInputClass };
