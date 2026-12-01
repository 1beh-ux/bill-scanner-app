// The one person view's engine (2026-11-30, docs/person-view-engine-2026-11-30.md): what the person page shows and
// allows in a context -- built-in defaults ← the organization's settings ← the event's override. Pure (client and
// server). Module access and field permissions are applied on top by the page / API, never loosened here.
export type BuiltinContext = "org" | "event" | "health";
export type ViewContext = BuiltinContext | `custom:${string}`;

export const BLOCKS = [
  "groups", "unused", "guardians", "registration", "eventAnswers", "healthNotes", "parentQuestions", "medsReported", "medPlans",
  "incidents", "diet", "allEvents", "communication", "personDocuments", "changes", "family",
] as const;
export type Block = (typeof BLOCKS)[number] | `group:${string}`;
export const FUNCTIONS = [
  "editProfile", "editGuardians", "accept", "priceCategory", "documents", "incidents", "medPlans", "sendSummary", "portalPreview", "sendLink",
  "deletePerson", "deleteRegistration", "reorder", "editFamily",
] as const;
export type Fn = (typeof FUNCTIONS)[number];

// layout (2026-11-30): the cards in 3 columns, in order -- each profile section is a card ("group:<id>"), each
// block too. One source: the view settings, changed in Pohledy or by dragging cards on the page.
export type LayoutEntry = { id: string; column: 1 | 2 | 3 };
export type ViewConfig = { label?: string; base?: BuiltinContext; hiddenBlocks: string[]; hiddenFields: string[]; disabledFunctions: string[]; layout?: LayoutEntry[] };
export type ViewsSetting = Record<string, Partial<ViewConfig>>;

const ALL_FN: Fn[] = [...FUNCTIONS];
// Built-in defaults: what each context hides / disables when nobody set anything.
export const DEFAULTS: Record<BuiltinContext, ViewConfig> = {
  org: { hiddenBlocks: ["registration", "eventAnswers", "healthNotes", "parentQuestions", "medsReported", "medPlans", "incidents", "diet"], hiddenFields: [], disabledFunctions: ["accept", "priceCategory", "documents", "incidents", "medPlans", "sendSummary", "deleteRegistration"] },
  event: { hiddenBlocks: ["unused", "parentQuestions", "medsReported", "medPlans", "incidents", "diet", "personDocuments", "changes", "family"], hiddenFields: [], disabledFunctions: ["incidents", "medPlans", "sendSummary", "reorder", "deletePerson", "sendLink", "editFamily"] },
  health: { hiddenBlocks: ["unused", "registration", "eventAnswers", "allEvents", "communication", "personDocuments", "changes", "family"], hiddenFields: [], disabledFunctions: ["accept", "priceCategory", "documents", "reorder", "deletePerson", "sendLink", "portalPreview", "deleteRegistration", "editFamily"] },
};

const strings = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))] : undefined);

// Where cards go when nobody placed them: the profile sections ("groups") in column 1, the rest per context.
export const DEFAULT_COLUMNS: Record<BuiltinContext, Record<string, 1 | 2 | 3>> = {
  org: { groups: 1, guardians: 2, family: 2, allEvents: 2, personDocuments: 2, diet: 2, registration: 3, eventAnswers: 3, changes: 3, communication: 3, healthNotes: 3, incidents: 3, medsReported: 3, medPlans: 3, parentQuestions: 3 },
  event: { groups: 1, registration: 2, eventAnswers: 2, guardians: 2, family: 3, healthNotes: 3, diet: 3, allEvents: 3, communication: 3, changes: 3, personDocuments: 3, incidents: 3, medsReported: 3, medPlans: 3, parentQuestions: 3 },
  health: { healthNotes: 1, incidents: 1, medsReported: 1, medPlans: 1, groups: 2, parentQuestions: 2, diet: 2, guardians: 3, family: 3, registration: 3, eventAnswers: 3, allEvents: 3, communication: 3, changes: 3, personDocuments: 3 },
};

/** The cards of a view in their columns: the saved layout first, then any card it doesn't place (new sections,
 *  blocks) where the defaults put it. Only the cards given (what exists / is shown) come back. */
export function columnsOf(v: ViewConfig & { base: BuiltinContext }, cards: string[]): string[][] {
  const cols: string[][] = [[], [], []];
  const placed = new Set<string>();
  for (const e of v.layout ?? []) if (cards.includes(e.id) && !placed.has(e.id)) (cols[e.column - 1].push(e.id), placed.add(e.id));
  for (const id of cards) {
    if (placed.has(id)) continue;
    const c = DEFAULT_COLUMNS[v.base][id.startsWith("group:") ? "groups" : id] ?? 3;
    cols[c - 1].push(id);
  }
  return cols;
}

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
      ...(Array.isArray(c.layout) && {
        layout: (c.layout as unknown[]).flatMap((x) => {
          const e = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
          return typeof e.id === "string" && (e.column === 1 || e.column === 2 || e.column === 3) ? [{ id: e.id.slice(0, 80), column: e.column as 1 | 2 | 3 }] : [];
        }).slice(0, 100),
      }),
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
  return { context, base, label: own.label, hiddenBlocks: pick("hiddenBlocks"), hiddenFields: pick("hiddenFields"), disabledFunctions: pick("disabledFunctions"), layout: event?.[context]?.layout ?? org[context]?.layout };
}

export const showsBlock = (v: ViewConfig, b: Block) => !v.hiddenBlocks.includes(b);
export const allows = (v: ViewConfig, f: Fn) => !v.disabledFunctions.includes(f) && ALL_FN.includes(f);
export const showsField = (v: ViewConfig, key: string) => !v.hiddenFields.includes(key);

/** The contexts there are: the built-in ones plus the organization's and the event's own. */
export function contextList(org: ViewsSetting, event?: ViewsSetting): { id: ViewContext; label?: string }[] {
  const custom = [...new Set([...Object.keys(org), ...Object.keys(event ?? {})].filter((k) => k.startsWith("custom:")))] as ViewContext[];
  return [...(["org", "event", "health"] as const).map((id) => ({ id })), ...custom.map((id) => ({ id, label: event?.[id]?.label ?? org[id]?.label }))];
}
