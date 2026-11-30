// The one person view's engine (2026-11-30, docs/person-view-engine-2026-11-30.md): what the person page shows and
// allows in a context -- built-in defaults ← the organization's settings ← the event's override. Pure (client and
// server). Module access and field permissions are applied on top by the page / API, never loosened here.
export type BuiltinContext = "org" | "event" | "health";
export type ViewContext = BuiltinContext | `custom:${string}`;

export const BLOCKS = [
  "groups", "unused", "guardians", "registration", "eventAnswers", "healthNotes", "parentQuestions", "medsReported", "medPlans",
  "incidents", "diet", "allEvents", "communication", "personDocuments", "changes",
] as const;
export type Block = (typeof BLOCKS)[number] | `group:${string}`;
export const FUNCTIONS = [
  "editProfile", "editGuardians", "accept", "priceCategory", "documents", "incidents", "medPlans", "sendSummary", "portalPreview", "sendLink",
  "deletePerson", "deleteRegistration", "reorder",
] as const;
export type Fn = (typeof FUNCTIONS)[number];

export type ViewConfig = { label?: string; base?: BuiltinContext; hiddenBlocks: string[]; hiddenFields: string[]; disabledFunctions: string[] };
export type ViewsSetting = Record<string, Partial<ViewConfig>>;

const ALL_FN: Fn[] = [...FUNCTIONS];
// Built-in defaults: what each context hides / disables when nobody set anything.
export const DEFAULTS: Record<BuiltinContext, ViewConfig> = {
  org: { hiddenBlocks: ["registration", "eventAnswers", "healthNotes", "parentQuestions", "medsReported", "medPlans", "incidents", "diet"], hiddenFields: [], disabledFunctions: ["accept", "priceCategory", "documents", "incidents", "medPlans", "sendSummary", "deleteRegistration"] },
  event: { hiddenBlocks: ["unused", "parentQuestions", "medsReported", "medPlans", "incidents", "diet", "personDocuments", "changes"], hiddenFields: [], disabledFunctions: ["incidents", "medPlans", "sendSummary", "reorder", "deletePerson", "sendLink"] },
  health: { hiddenBlocks: ["unused", "registration", "eventAnswers", "allEvents", "communication", "personDocuments", "changes"], hiddenFields: [], disabledFunctions: ["accept", "priceCategory", "documents", "reorder", "deletePerson", "sendLink", "portalPreview", "deleteRegistration"] },
};

const strings = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))] : undefined);

/** A stored setting, cleaned (unknown keys and wrong types dropped). */
export function readViews(raw: unknown): ViewsSetting {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: ViewsSetting = {};
  for (const [id, v] of Object.entries(o)) {
    if (!(id in DEFAULTS) && !/^custom:[a-z0-9_-]{1,40}$/.test(id)) continue;
    const c = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
    out[id] = {
      ...(typeof c.label === "string" && c.label.trim() && { label: c.label.trim().slice(0, 60) }),
      ...(c.base === "org" || c.base === "event" || c.base === "health" ? { base: c.base } : {}),
      ...(strings(c.hiddenBlocks) && { hiddenBlocks: strings(c.hiddenBlocks) }),
      ...(strings(c.hiddenFields) && { hiddenFields: strings(c.hiddenFields) }),
      ...(strings(c.disabledFunctions) && { disabledFunctions: strings(c.disabledFunctions) }),
    };
  }
  return out;
}

/** The effective config of a context: defaults ← organization ← event (each level replaces the lists it sets). */
export function resolveView(context: ViewContext, org: ViewsSetting, event?: ViewsSetting): ViewConfig & { context: ViewContext; base: BuiltinContext } {
  const own = { ...(org[context] ?? {}), ...(event?.[context] ?? {}) };
  const base: BuiltinContext = context in DEFAULTS ? (context as BuiltinContext) : (own.base ?? "event");
  const d = DEFAULTS[base];
  const pick = (k: "hiddenBlocks" | "hiddenFields" | "disabledFunctions") => event?.[context]?.[k] ?? org[context]?.[k] ?? d[k];
  return { context, base, label: own.label, hiddenBlocks: pick("hiddenBlocks"), hiddenFields: pick("hiddenFields"), disabledFunctions: pick("disabledFunctions") };
}

export const showsBlock = (v: ViewConfig, b: Block) => !v.hiddenBlocks.includes(b);
export const allows = (v: ViewConfig, f: Fn) => !v.disabledFunctions.includes(f) && ALL_FN.includes(f);
export const showsField = (v: ViewConfig, key: string) => !v.hiddenFields.includes(key);

/** The contexts there are: the built-in ones plus the organization's and the event's own. */
export function contextList(org: ViewsSetting, event?: ViewsSetting): { id: ViewContext; label?: string }[] {
  const custom = [...new Set([...Object.keys(org), ...Object.keys(event ?? {})].filter((k) => k.startsWith("custom:")))] as ViewContext[];
  return [...(["org", "event", "health"] as const).map((id) => ({ id })), ...custom.map((id) => ({ id, label: event?.[id]?.label ?? org[id]?.label }))];
}
