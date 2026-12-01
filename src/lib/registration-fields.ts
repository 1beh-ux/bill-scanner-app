// Basic vs. detailed profile data and per-event required fields
// (docs/registration-slice5-spec.md) -- pure, no DB, no Node-only imports:
// the portal, the public form, the admin roster and the self-check
// (scripts/test-registration-slice5.ts) share it.
import { toBoolean } from "@/lib/participant-fields";
import { writeTargets } from "@/lib/field-write-targets";
import { choiceAnswer } from "@/lib/participant-fields";
import { readFormConfig } from "@/lib/form-config";
import { isIsoDate, type PortalAccessLevel } from "@/lib/portal-rules";

export type FieldAudience = "both" | "children" | "adults";
export type FieldLevel = "basic" | "detailed";
export const FIELD_AUDIENCES: FieldAudience[] = ["both", "children", "adults"];
export const FIELD_LEVELS: FieldLevel[] = ["basic", "detailed"];

/** Whether a field is for this person. Unknown (null: a participant not linked to a person) = only fields for both. */
export const appliesTo = (audience: FieldAudience | undefined, isAdult: boolean | null) =>
  !audience || audience === "both" || (isAdult != null && audience === (isAdult ? "adults" : "children"));

/**
 * A select's options for one person (2026-10-22): adults get the field's own adult list when it has one
 * (Žena / Muž instead of Dívka / Chlapec). isAdult unknown (admin screens, event copies) = both lists.
 */
export function optionsFor(f: { options: unknown; adultOptions?: unknown }, isAdult?: boolean | null): unknown {
  const list = (o: unknown) => (Array.isArray(o) ? o.filter((x): x is string => typeof x === "string") : []);
  const adult = list(f.adultOptions);
  if (!adult.length) return f.options;
  if (isAdult === true) return adult;
  if (isAdult === false) return f.options;
  return [...new Set([...list(f.options), ...adult])];
}

/**
 * A value of the OTHER age group's options (2026-11-26: "Muž" for a child, "Chlapec" for an adult) -> the option at
 * the same position in this person's list ("Chlapec" / "Muž"); null = nothing to change (fits, unknown, no split).
 */
export function ageOptionSwap(f: { options: unknown; adultOptions?: unknown }, value: string, isAdult: boolean): string | null {
  const list = (o: unknown) => (Array.isArray(o) ? o.filter((x): x is string => typeof x === "string") : []);
  const kids = list(f.options), adults = list(f.adultOptions);
  if (!kids.length || !adults.length) return null;
  const [mine, other] = isAdult ? [adults, kids] : [kids, adults];
  const v = value.trim();
  if (!v || mine.includes(v)) return null;
  const i = other.indexOf(v);
  return i >= 0 && i < mine.length ? mine[i] : null;
}

// --- Asked at registration (spec 2-3) --------------------------------------

export type TemplateRule = { key: string; label: string; fieldType: string; options: unknown; adultOptions?: unknown; portalAccess: PortalAccessLevel; audience: FieldAudience; level: FieldLevel; storage?: string };
export type EventFieldRule = { key: string; label: string; fieldType: string; options: unknown; kind: string; requiredOnRegistration: boolean; formConfig?: unknown; active?: boolean };

/**
 * One field the registration step asks: a profile field (the event's field has
 * an active org template -- answer goes to the profile by its portal rule) or
 * an event question (event-only field -- answer stays on the participant).
 */
export type AskedField = {
  key: string;
  label: string;
  fieldType: string;
  options: unknown;
  source: "profile" | "event";
  access: "edit" | "approval" | null;
  level: FieldLevel;
  audience: FieldAudience;
  // Decision A (field-write-targets.ts): "event" = the registration only. Missing = "profile" (today).
  storage?: string;
  // Pole -> Formulář (form-config.ts): set only for a question with its own settings. required false = may stay
  // empty; when "after" = after acceptance; hint = a line under the question. Missing = today's rules.
  required?: boolean;
  when?: "registration" | "after";
  hint?: string | null;
  // Where on the form (2026-11-26): "person" = with name and birth date; and the position set on the Formulář screen.
  place?: "person" | "questions";
  order?: number | null;
};

/**
 * What an event asks of one person when registering: its custom fields marked
 * "Vyžadovat při přihlášce". A template field only while parents may edit it
 * (edit / approval) and only for its audience; an event-only field is asked of
 * everyone. `isAdult` undefined = don't filter by audience (the public form
 * filters per person itself). Profile fields in the parents' order (the templates map's
 * order, Šablony -> Účastníci -> Pořadí polí), then the event's own questions in event order.
 */
export function askedFields(eventFields: EventFieldRule[], templates: Map<string, TemplateRule>, isAdult?: boolean | null): AskedField[] {
  const out: AskedField[] = [];
  for (const f of eventFields) {
    // A question with its own settings (Pole -> Formulář): asked as set, independent of the parent portal.
    const cfg = f.kind === "custom" && f.active !== false ? readFormConfig(f.formConfig) : null;
    if (cfg) {
      if (!cfg.ask) continue;
      const tc = templates.get(f.key);
      const audience = cfg.audience ?? tc?.audience ?? "both";
      if (isAdult !== undefined && !appliesTo(audience, isAdult)) continue;
      out.push({
        key: f.key,
        label: cfg.label ?? tc?.label ?? f.label,
        fieldType: tc?.fieldType ?? f.fieldType,
        options: tc ? optionsFor(tc, isAdult) : f.options,
        source: tc ? "profile" : "event",
        // Answering the question writes the profile (a proposal when parents only propose changes there).
        access: tc ? (tc.portalAccess === "approval" ? "approval" : "edit") : null,
        level: cfg.when === "after" ? "detailed" : "basic",
        audience,
        storage: tc?.storage,
        required: cfg.required,
        when: cfg.when,
        hint: cfg.hint,
        place: cfg.place,
        order: cfg.order ?? null,
      });
      continue;
    }
    if (f.kind !== "custom" || !f.requiredOnRegistration) continue;
    const t = templates.get(f.key);
    if (!t) {
      out.push({ key: f.key, label: f.label, fieldType: f.fieldType, options: f.options, source: "event", access: null, level: "basic", audience: "both" });
      continue;
    }
    if (t.portalAccess !== "edit" && t.portalAccess !== "approval") continue;
    if (isAdult !== undefined && !appliesTo(t.audience, isAdult)) continue;
    out.push({ key: t.key, label: t.label, fieldType: t.fieldType, options: optionsFor(t, isAdult), source: "profile", access: t.portalAccess, level: t.level, audience: t.audience, storage: t.storage });
  }
  const rank = new Map([...templates.keys()].map((k, i) => [k, i]));
  const at = (f: AskedField) => (f.source === "event" ? Number.MAX_SAFE_INTEGER : (rank.get(f.key) ?? Number.MAX_SAFE_INTEGER));
  // Array.sort is stable: event questions keep their event order after the profile fields. An order set on the
  // Formulář screen (2026-11-26) wins; the rest follow in the organization's order.
  const sorted = out.sort((a, b) => at(a) - at(b));
  if (!sorted.some((f) => f.order != null)) return sorted;
  const pos = new Map(sorted.map((f, i) => [f.key, f.order ?? 100000 + i]));
  return sorted.sort((a, b) => pos.get(a.key)! - pos.get(b.key)!);
}

/**
 * Two-step registration (2026-10-23, Event.detailsAfterAcceptance): registering asks only the basic
 * profile fields; the detailed ones and the event's own questions are filled after acceptance (portal
 * registration card, or the participant's own link). Off = everything at once, as before.
 */
export const isBasicAsk = (f: AskedField) => (f.when ? f.when === "registration" : f.source === "profile" && f.level === "basic");
export const askedNow = (asked: AskedField[], later: boolean) => (later ? asked.filter(isBasicAsk) : asked);
export const askedLater = (asked: AskedField[], later: boolean) => (later ? asked.filter((f) => !isBasicAsk(f)) : []);

const selectOptions = (options: unknown) => (Array.isArray(options) ? options.filter((o): o is string => typeof o === "string") : []);

/** One submitted value by the field's type: "" = empty, null = invalid (unknown select option, bad date). */
export function cleanFieldValue(f: { fieldType: string; options: unknown }, raw: unknown): string | null {
  const value = typeof raw === "string" ? raw.trim().slice(0, 2000) : "";
  if (!value) return "";
  if (f.fieldType === "select" && selectOptions(f.options).length && !selectOptions(f.options).includes(value)) return null;
  if (f.fieldType === "date" && !isIsoDate(value)) return null;
  // 2026-12-01: read like everywhere else (ANO / Ano / x / 1 / the field's own words = yes) -- an untouched, ticked
  // box sends back the stored "ANO" (e.g. from an import), which the old strict "true" check turned into "false".
  if (f.fieldType === "boolean" || f.fieldType === "consent") return toBoolean(value, f.options) ?? "false";
  // Fields Manager types (phase 3c). Several choices: items one per line, each a listed option.
  if (f.fieldType === "multi") {
    const items = [...new Set(value.split("\n").map((x) => x.trim()).filter(Boolean))];
    const opts = selectOptions(f.options);
    return opts.length && items.some((x) => !opts.includes(x)) ? null : items.join("\n");
  }
  if (f.fieldType === "email") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
  if (f.fieldType === "phone") return /^\+?[\d\s()-]{6,20}$/.test(value) ? value : null;
  return value;
}

/** The "Údaje jsou aktuální" tick: some shown detailed profile field came pre-filled. */
export const needsReviewTick = (asked: AskedField[], prefill: Record<string, string>) => asked.some((f) => f.source === "profile" && f.level === "detailed" && !!prefill[f.key]?.trim());

/**
 * One person's answers -> clean values (every asked key) or error codes (the
 * empty/invalid keys, "reviewed" when the tick is needed and missing). An
 * unticked Ano/Ne box is an answer ("false").
 */
export function checkAnswers(
  asked: AskedField[],
  raw: unknown,
  opts: { prefill: Record<string, string>; reviewed: boolean }
): { ok: true; values: Record<string, string> } | { ok: false; errors: string[] } {
  const answers = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const values: Record<string, string> = {};
  const errors: string[] = [];
  for (const f of asked) {
    if (f.fieldType === "calculated") continue; // shown, never answered
    // An untouched Ano/Ne box: "Ano" when the field is prefilled, else "Ne".
    const v = (f.fieldType === "boolean" || f.fieldType === "consent") && !answers[f.key] ? choiceAnswer(f, "") || "false" : cleanFieldValue(f, answers[f.key]);
    // An optional question (Formulář settings) may stay empty; a consent still needs its tick when required.
    if (!v || (f.fieldType === "consent" && f.required && v !== "true")) {
      if (f.required === false && v !== null) continue;
      errors.push(f.key);
    } else values[f.key] = v;
  }
  if (needsReviewTick(asked, opts.prefill) && !opts.reviewed) errors.push("reviewed");
  return errors.length ? { ok: false, errors } : { ok: true, values };
}

/**
 * Where checked answers go: all onto the participant (they are the
 * registration's answers); profile fields also to the profile -- `edit`
 * applied when different from the live value, `approval` a pending change when
 * different from what the parent was shown (live, or their pending proposal);
 * event questions nowhere else.
 */
export function routeAnswers(
  asked: AskedField[],
  values: Record<string, string>,
  live: Record<string, string>,
  shown: Record<string, string>
): { participant: Record<string, string>; profile: Record<string, string>; proposals: { key: string; oldValue: string; newValue: string }[] } {
  const out = { participant: { ...values }, profile: {} as Record<string, string>, proposals: [] as { key: string; oldValue: string; newValue: string }[] };
  for (const f of asked) {
    const v = values[f.key];
    if (v === undefined) continue;
    const to = writeTargets({ fromTemplate: f.source === "profile", storage: f.storage, portalAccess: f.access }, { source: "portal" }).profile;
    if (to === "write" && v !== (live[f.key] ?? "")) out.profile[f.key] = v;
    if (to === "propose" && v !== (shown[f.key] ?? live[f.key] ?? "")) out.proposals.push({ key: f.key, oldValue: live[f.key] ?? "", newValue: v });
  }
  return out;
}

/**
 * Status "missing" (spec 5): an asked field is empty -- profile fields on the
 * person's profile (no linked person: the participant's own values), event
 * questions on the participant.
 */
export const askedMissing = (asked: AskedField[], profile: Record<string, string> | null, participant: Record<string, string | undefined>) =>
  asked.some((f) => f.required !== false && f.fieldType !== "calculated" && !(f.source === "profile" && profile ? profile[f.key] : participant[f.key])?.trim());
