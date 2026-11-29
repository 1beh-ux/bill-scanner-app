"use client";

import { useCallback, useEffect, useState, Fragment } from "react";
import { MarkdownText } from "@/components/registration/Markdown";
import { OrgFooter, OrgName, type PublicOrg } from "@/components/registration/OrgBrand";
import ThemeToggle from "@/components/registration/ThemeToggle";
import { postScrollTop } from "@/components/embed/embed-client";
import FieldInput, { portalInputClass as inputClass } from "@/components/registration/FieldInput";
import FieldShell, { fieldProblem } from "@/components/registration/FieldShell";
import PersonPrice from "@/components/registration/PersonPrice";
import { allowedCategories, categoryFromAnswer, derivesCategory, previewPrices, type PriceRules } from "@/lib/price-rules";
import { MAX_PERSONS, type FormField } from "@/lib/public-registration";
import { appliesTo, optionsFor } from "@/lib/registration-fields";
import { inputOptions, type GuardianQuestion } from "@/lib/guardian-fields";

// The public new-family form (docs/registration-slice3-spec.md D): 1+ adults
// and/or children, each with the org fields the portal shows (required ones
// marked), "same details as the first person", guardians for the children
// (adults ticked as guardian + extra ones), a price category per person and
// the live price incl. the household discount. Validated again on the server.
type Person = {
  isAdult: boolean;
  firstName: string;
  lastName: string;
  birthDate: string;
  email: string;
  phone: string;
  guardianOfChildren: boolean;
  // The guardian questions' answers of an adult ticked as a guardian (own guardian fields).
  guardianExtra?: Record<string, string>;
  values: Record<string, string>;
  category?: string;
  oddil?: string;
};
type Guardian = { name: string; email: string; phone: string; relationship: string; extra?: Record<string, string> };
type EventInfo = {
  name: string;
  // The name for parents (2026-11-29), when set.
  publicTitle?: string | null;
  kind: "event" | "membership";
  membershipYear: number | null;
  startDate: string;
  endDate: string;
  registrationDeadline: string | null;
  landingContent: string | null;
  hideHeader: boolean;
  // Event.publicAudience (null = any).
  audience?: "children" | "children_adults" | "any";
  // Two-step registration: detailed details only after acceptance (a note under the form's hint).
  detailsLater?: boolean;
  memberPriceCzk: number | null;
  nonMemberPriceCzk: number | null;
};

const btnPrimary = "rounded-lg bg-ember px-4 py-2.5 text-[15px] font-medium text-white hover:bg-ember-hover disabled:opacity-50";
const btn = "rounded-lg border border-mist px-3 py-2 text-[14px] text-ink hover:bg-paper-2 disabled:opacity-50";
const card = "rounded-lg border border-mist bg-paper p-4";
const date = (d: string | null) => (d ? new Date(d).toLocaleDateString("cs-CZ", { timeZone: "UTC" }) : "—");
const newPerson = (isAdult: boolean): Person => ({
  isAdult,
  firstName: "",
  lastName: "",
  birthDate: "",
  email: "",
  phone: "",
  guardianOfChildren: isAdult,
  values: {},
});

export default function PublicForm({
  slug,
  event,
  fields,
  rules,
  oddil,
  offer,
  org,
  strings,
  guardianQs = [],
}: {
  slug: string;
  org: PublicOrg;
  event: EventInfo;
  fields: FormField[];
  rules: PriceRules | null;
  oddil: { key: string; label: string; options: string[] } | null;
  // "Nabídnout členství": the offered registration's token -- pre-fill from it after the birth date.
  offer?: string;
  strings: Record<string, string>;
  // The guardian questions (src/lib/guardian-fields.ts): phone / relationship + the organization's own fields.
  guardianQs?: GuardianQuestion[];
}) {
  const t = useCallback(
    (key: string, vars?: Record<string, string>) => {
      let s = strings[key] ?? key;
      for (const [k, v] of Object.entries(vars ?? {})) s = s.replace(`{${k}}`, v);
      return s;
    },
    [strings]
  );
  // Starts with a child (the main case); adults only as the event allows (Event.publicAudience).
  const audience = event.audience ?? "any";
  // 2026-11-26: a form open to children and adults starts empty with "Registruji primárně: Dítě / Dospělý";
  // children only (or adults only with a child) starts with a child as before.
  const [persons, setPersons] = useState<Person[]>(audience === "any" ? [] : [newPerson(false)]);
  const [guardians, setGuardians] = useState<Guardian[]>([]);
  const [note, setNote] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[] | null>(null);
  // After the first click on "Odeslat": empty required answers are marked on the fields themselves.
  const [tried, setTried] = useState(false);
  const shellTexts = { optional: t("portal.fieldOptional"), invalid: t("portal.fieldInvalid"), missing: t("portal.fieldMissing") };
  const [done, setDone] = useState(false);
  const [receipt, setReceipt] = useState<{ reference: string | null; mailPossible: boolean }>({ reference: null, mailPossible: true });
  // Embedded (?embed=1): bring the frame into view after a submit or an error.
  useEffect(() => {
    if (done || errors) postScrollTop();
  }, [done, errors]);
  // The family's portal link -- only when the event auto-sends (slice 4 #10).
  const [portalLink, setPortalLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [offerBirth, setOfferBirth] = useState("");
  const [offerState, setOfferState] = useState<"ask" | "busy" | "done" | "wrong" | "throttled" | "gone">("ask");

  async function prefill() {
    setOfferState("busy");
    const res = await fetch(`/api/public/r/${slug}/offer`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: offer, birthDate: offerBirth }) }).catch(() => null);
    if (!res?.ok) return setOfferState(res?.status === 403 ? "wrong" : res?.status === 429 ? "throttled" : "gone");
    const d = (await res.json()) as { person: { firstName: string; lastName: string; birthDate: string; isAdult: boolean; values: Record<string, string> }; guardians: Guardian[] };
    setPersons([{ ...newPerson(d.person.isAdult), firstName: d.person.firstName, lastName: d.person.lastName, birthDate: d.person.birthDate, values: d.person.values }]);
    if (!d.person.isAdult) setGuardians(d.guardians);
    setOfferState("done");
  }

  const title = event.publicTitle || (event.kind === "membership" ? t("portal.membership", { year: String(event.membershipYear ?? "") }) : event.name);
  const setPerson = (i: number, patch: Partial<Person>) => setPersons((p) => p.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const categoriesOf = (p: Person) => (rules ? allowedCategories(rules, p.isAdult).map((c) => ({ key: c.key, label: c.label, asksOddil: !!c.asksOddil })) : []);
  // The category: by the Oddíl answer when the event says so (2026-11-26), else the person's choice / the first one.
  const categoryOf = (p: Person) =>
    derivesCategory(rules) ? categoryFromAnswer(rules, p.values[rules.oddilFieldKey] || p.oddil, p.isAdult)?.key : (p.category ?? categoriesOf(p)[0]?.key);
  // Only the fields for this person (slice 5 #1: children / adults / both).
  const fieldsOf = (p: Person) => fields.filter((f) => appliesTo(f.audience, p.isAdult));
  const gq = (key: string) => guardianQs.find((q) => q.key === key);
  // A guardian question's wording: the form's own, else the app's text (phone / relationship) or the field's name.
  const gLabel = (q: GuardianQuestion) => (q.ownLabel ? q.label : q.key === "phone" ? t("portal.guardianPhone") : q.key === "relationship" ? t("portal.guardianRelationship") : q.label);
  const ownGuardianQs = guardianQs.filter((q) => !q.fixed);
  const guardianInputs = (extra: Record<string, string> | undefined, onExtra: (e: Record<string, string>) => void) =>
    ownGuardianQs.map((q) => (
      <FieldShell key={q.key} className="sm:col-span-2" label={gLabel(q)} required={q.required && q.fieldType !== "boolean"} hint={q.hint} problem={fieldProblem({ ...q, required: q.required }, extra?.[q.key], tried)} texts={shellTexts}>
        <FieldInput field={{ ...q, options: inputOptions(q) }} value={extra?.[q.key] ?? ""} required={q.required && q.fieldType !== "boolean" && q.fieldType !== "consent"} onChange={(v) => onExtra({ ...(extra ?? {}), [q.key]: v })} yesLabel={t("portal.yes")} />
      </FieldShell>
    ));
  // One question of a person (both places of the form use it).
  const fieldInput = (p: Person, i: number, f: FormField, j: number, list: FormField[]) => (
    <Fragment key={f.key}>
      {/* A heading where the organization's own profile part starts (e.g. "Adresa"). */}
      {f.group && f.group !== list[j - 1]?.group && <h4 className="mt-2 text-[14px] font-semibold text-ink sm:col-span-2">{f.group}</h4>}
      <FieldShell
        label={f.label}
        required={f.required && f.fieldType !== "boolean" && f.fieldType !== "calculated"}
        hint={f.hint}
        problem={fieldProblem({ ...f, options: optionsFor(f, p.isAdult) }, p.values[f.key], tried)}
        texts={shellTexts}
      >
        <FieldInput
          field={{ ...f, options: f.fieldType === "calculated" ? f.options : optionsFor(f, p.isAdult) }}
          value={p.values[f.key] ?? ""}
          required={f.required && f.fieldType !== "boolean" && f.fieldType !== "consent" && f.fieldType !== "calculated"}
          onChange={(v) => setPerson(i, { values: { ...p.values, [f.key]: v } })}
          yesLabel={t("portal.yes")}
          // A calculated field: shown live from this person's answers (names and birth date included).
          calc={{
            values: { ...p.values, participant_first_name: p.firstName, participant_last_name: p.lastName, Name: `${p.firstName} ${p.lastName}`.trim(), datum_narozeni: p.birthDate, is_adult: p.isAdult ? "Ano" : "Ne" },
            eventStart: event.startDate,
            missingLabel: t("portal.calcMissing"),
            labelOf: (k) => fields.find((x) => x.key === k)?.label ?? k,
            // The contact e-mail as the registration will have it: an adult's own, a child's guardians (adults ticked first).
            person: {
              isAdult: p.isAdult,
              guardians: (p.isAdult ? [p.email] : [...persons.filter((x) => x.isAdult && x.guardianOfChildren).map((x) => x.email), ...guardians.map((g) => g.email)]).filter(Boolean).map((email) => ({ email, receivesCommunications: true })),
              emailKeys: fields.filter((x) => x.fieldType === "email").map((x) => x.key),
            },
          }}
        />
      </FieldShell>
    </Fragment>
  );
  // "Vyplnit stejné údaje jako osoba 1" (2026-10-27): copies the first person's answers into this person's
  // empty fields, all still editable -- not a select answer this person can't have (Muž for a child) nor a
  // field with its own adult options (Pohlaví): those are personal.
  const copyFromFirst = (i: number) => {
    const first = persons[0];
    const p = persons[i];
    const copied: Record<string, string> = {};
    for (const f of fieldsOf(p)) {
      const v = first.values[f.key];
      if (!v || p.values[f.key] || (Array.isArray(f.adultOptions) && f.adultOptions.length)) continue;
      const opts = optionsFor(f, p.isAdult);
      if (f.fieldType === "select" && Array.isArray(opts) && opts.length && !opts.includes(v)) continue;
      copied[f.key] = v;
    }
    setPerson(i, { values: { ...p.values, ...copied } });
  };
  const prices = previewPrices(
    { rules, memberPriceCzk: event.memberPriceCzk, nonMemberPriceCzk: event.nonMemberPriceCzk, eventStart: new Date(event.startDate), alreadyRegistered: 0, inFamily: true },
    persons.map((p) => ({ category: categoryOf(p), isAdult: p.isAdult, isMember: false }))
  );
  const total = prices.reduce<number>((s, p) => s + (p ?? 0), 0);
  const hasChildren = persons.some((p) => !p.isAdult);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors(null);
    const body = {
      website,
      note,
      guardians,
      offer,
      persons: persons.map((p) => ({ ...p, category: categoryOf(p) })),
    };
    const res = await fetch(`/api/public/r/${slug}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      const d = await res.json().catch(() => ({}));
      setPortalLink(d.portalLink ?? null);
      setReceipt({ reference: d.reference ?? null, mailPossible: d.mailPossible !== false });
      return setDone(true);
    }
    const d = res ? await res.json().catch(() => ({})) : {};
    setErrors(res?.status === 429 ? [t("public.throttled")] : Array.isArray(d.fields) ? d.fields.map(describe) : [t("public.failed")]);
  }

  // "p1.firstName" -> "Osoba 2: Jméno"
  function describe(code: string): string {
    const m = /^([pg])(\d+)\.(.+)$/.exec(code);
    if (!m) return t(`public.err.${code}`);
    const gq = guardianQs.find((q) => q.key === m[3] || `guardian_${q.key}` === m[3]);
    const what = fields.find((f) => f.key === m[3])?.label ?? (m[3] === oddil?.key ? oddil.label : gq ? gLabel(gq) : t(`public.err.${m[3]}`));
    return `${t(m[1] === "p" ? "public.personN" : "public.guardianN", { n: String(Number(m[2]) + 1) })}: ${what}`;
  }

  if (done) {
    return (
      <div className="pub-container mx-auto w-full max-w-2xl p-4 pb-16">
        <ThemeToggle label={t("portal.toggleTheme")} />
        {!event.hideHeader && (
          <>
            <OrgName org={org} />
            <p className="text-[12px] uppercase tracking-wide text-ink-secondary">{t("public.title")}</p>
            <h1 className="mb-4 mt-1 text-[24px] font-semibold text-ink">{title}</h1>
          </>
        )}
        <div className={card + " flex flex-col gap-2"}>
          <p className="text-[16px] font-semibold text-ink">{t("public.doneTitle")}</p>
          {/* R4-2 (audit2): what was sent, read-only, with a reference to quote. */}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[14px]">
            <dt className="text-ink-secondary">{t("public.summaryEvent")}</dt>
            <dd className="text-ink">{title}</dd>
            <dt className="text-ink-secondary">{t("public.summaryPersons")}</dt>
            <dd className="text-ink">{persons.map((p) => [p.firstName, p.lastName].filter(Boolean).join(" ")).filter(Boolean).join(", ")}</dd>
            {guardians.some((g) => g.email) && (
              <>
                <dt className="text-ink-secondary">{t("public.summaryEmail")}</dt>
                <dd className="text-ink [overflow-wrap:anywhere]">{guardians.map((g) => g.email).filter(Boolean).join(", ")}</dd>
              </>
            )}
            {receipt.reference && (
              <>
                <dt className="text-ink-secondary">{t("public.summaryReference")}</dt>
                <dd className="font-medium text-ink">{receipt.reference}</dd>
              </>
            )}
          </dl>
          {portalLink ? (
            <>
              <p className="text-[14px] text-ink">{t(receipt.mailPossible ? "public.doneLinkHint" : "public.doneLinkHintNoMail")}</p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 rounded bg-paper-2 px-2 py-1.5 text-[13px] text-ink [overflow-wrap:anywhere]">{portalLink}</code>
                <button
                  type="button"
                  onClick={() =>
                    navigator.clipboard
                      .writeText(portalLink)
                      .then(() => setCopied(true))
                      .catch(() => {})
                  }
                  className={btn}
                >
                  {t(copied ? "public.copied" : "public.copyLink")}
                </button>
              </div>
              <p className="text-[13px] text-ink-secondary">{t("public.doneLinkGate")}</p>
            </>
          ) : (
            <p className="text-[14px] text-ink-secondary">{t(receipt.mailPossible ? "public.doneHint" : "public.doneHintNoMail")}</p>
          )}
        </div>
        <OrgFooter org={org} label={t("portal.contact")} />
      </div>
    );
  }

  return (
    <div className="pub-container mx-auto w-full max-w-4xl p-4 pb-16">
      <ThemeToggle label={t("portal.toggleTheme")} />
      {/* "Skrýt nadpis" (event setting): the embedding page has its own. */}
      {!event.hideHeader && (
        <>
          <OrgName org={org} />
          <p className="text-[12px] uppercase tracking-wide text-ink-secondary">{t("public.title")}</p>
          <h1 className="mt-1 text-[24px] font-semibold text-ink">{title}</h1>
          <p className="mb-4 text-[13px] text-ink-secondary">
            {date(event.startDate)} – {date(event.endDate)}
            {event.registrationDeadline && ` · ${t("portal.deadline", { date: date(event.registrationDeadline) })}`}
          </p>
        </>
      )}
      {event.landingContent && (
        <MarkdownText text={event.landingContent} className={card + " mb-6 text-[15px] leading-relaxed text-ink"} />
      )}

      <form onSubmit={submit} className="flex flex-col gap-4">
        <h2 className="text-[18px] font-semibold text-ink">{t("public.formTitle")}</h2>
        <p className="text-[13px] text-ink-secondary">{t("public.formHint")}</p>
        {event.detailsLater && <p className="text-[13px] text-ink-secondary">{t("public.detailsLaterNote")}</p>}
        {offer && offerState !== "done" && offerState !== "gone" && (
          <div className={card + " flex flex-col gap-2"}>
            <p className="text-[14px] font-medium text-ink">{t("public.offerTitle")}</p>
            <p className="text-[13px] text-ink-secondary">{t("public.offerHint")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <input type="date" value={offerBirth} onChange={(e) => setOfferBirth(e.target.value)} aria-label={t("portal.gateLabel")} className={inputClass + " max-w-[12rem]"} />
              <button type="button" onClick={prefill} disabled={!offerBirth || offerState === "busy"} className={btn}>
                {t("public.offerFill")}
              </button>
            </div>
            {offerState === "wrong" && <p className="text-[13px] text-red-600">{t("portal.gateWrong")}</p>}
            {offerState === "throttled" && <p className="text-[13px] text-red-600">{t("portal.gateThrottled")}</p>}
          </div>
        )}
        {offerState === "done" && <p className="text-[13px] text-pine">{t("public.offerDone")}</p>}
        {/* Honeypot: invisible to people, bots fill it in. */}
        <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />

        {persons.length === 0 && (
          <section className={card + " flex flex-col gap-3"}>
            <h3 className="text-[16px] font-semibold text-ink">{t("public.primaryTitle")}</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => setPersons([newPerson(false)])} className={btn + " py-4 text-[16px] font-medium"}>
                {t("public.primaryChild")}
              </button>
              <button type="button" onClick={() => setPersons([newPerson(true)])} className={btn + " py-4 text-[16px] font-medium"}>
                {t("public.primaryAdult")}
              </button>
            </div>
            <p className="text-[13px] text-ink-secondary">{t("public.primaryHint")}</p>
          </section>
        )}
        {persons.map((p, i) => (
          <section key={i} className={card + " flex flex-col gap-3"}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[16px] font-semibold text-ink">
                {t("public.personN", { n: String(i + 1) })} · {t(p.isAdult ? "public.adult" : "public.child")}
              </h3>
              {persons.length > 1 && (
                <button type="button" onClick={() => setPersons((x) => x.filter((_, j) => j !== i))} className="text-[14px] text-red-600">
                  {t("portal.remove")}
                </button>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-[13px] text-ink-secondary">
                {t("public.firstName")} *
                <input required value={p.firstName} onChange={(e) => setPerson(i, { firstName: e.target.value })} className={inputClass + " mt-1"} />
              </label>
              <label className="text-[13px] text-ink-secondary">
                {t("public.lastName")} *
                <input required value={p.lastName} onChange={(e) => setPerson(i, { lastName: e.target.value })} className={inputClass + " mt-1"} />
              </label>
              <label className="text-[13px] text-ink-secondary">
                {t("portal.reviewBirth")} *
                <input required type="date" value={p.birthDate} onChange={(e) => setPerson(i, { birthDate: e.target.value })} className={inputClass + " mt-1"} />
              </label>
              {p.isAdult && (
                <>
                  <label className="text-[13px] text-ink-secondary">
                    {t("portal.guardianEmail")} *
                    <input required type="email" value={p.email} onChange={(e) => setPerson(i, { email: e.target.value })} className={inputClass + " mt-1"} />
                  </label>
                  <label className="text-[13px] text-ink-secondary">
                    {t("portal.guardianPhone")}
                    {p.guardianOfChildren && gq("phone")?.required && hasChildren && " *"}
                    <input type="tel" required={p.guardianOfChildren && !!gq("phone")?.required && hasChildren} value={p.phone} onChange={(e) => setPerson(i, { phone: e.target.value })} className={inputClass + " mt-1"} />
                  </label>
                  <label className="flex items-center gap-2 self-end text-[14px] text-ink">
                    <input type="checkbox" checked={p.guardianOfChildren} onChange={(e) => setPerson(i, { guardianOfChildren: e.target.checked })} />
                    {t("public.isGuardian")}
                  </label>
                  {/* The organization's own guardian questions (e.g. consent to mail): every adult, for their own contact. */}
                  {guardianInputs(p.guardianExtra, (guardianExtra) => setPerson(i, { guardianExtra }))}
                </>
              )}
              {/* Questions placed with the person on the Formulář screen (e.g. the child's own phone). */}
              {fieldsOf(p).filter((f) => f.place === "person").map((f, j, list) => fieldInput(p, i, f, j, list))}
            </div>
            {fieldsOf(p).length > 0 && i > 0 && (
              <button type="button" onClick={() => copyFromFirst(i)} className="self-start text-[14px] text-ember underline hover:no-underline">
                {t("public.copyFromFirst")}
              </button>
            )}
            {fieldsOf(p).some((f) => f.place !== "person") && (
              <div className="grid gap-3 sm:grid-cols-2">
                {fieldsOf(p).filter((f) => f.place !== "person").map((f, j, list) => fieldInput(p, i, f, j, list))}
              </div>
            )}
            <PersonPrice
              categories={categoriesOf(p)}
              derived={derivesCategory(rules) ? { show: rules.categoryShow ?? "readonly", askOddil: !fields.some((f) => f.key === rules.oddilFieldKey) } : undefined}
              category={categoryOf(p)}
              onCategory={(category) => setPerson(i, { category })}
              oddil={oddil}
              oddilValue={p.oddil}
              onOddil={(v) => setPerson(i, { oddil: v })}
              price={prices[i]}
              t={t}
            />
          </section>
        ))}

        {persons.length > 0 && persons.length < MAX_PERSONS && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setPersons((x) => [...x, newPerson(false)])} className={btn}>
              + {t("public.addChild")}
            </button>
            {audience !== "children" && (
              <button type="button" onClick={() => setPersons((x) => [...x, newPerson(true)])} className={btn}>
                + {t(audience === "children_adults" ? "public.addAdultWithChild" : "public.addAdult")}
              </button>
            )}
          </div>
        )}

        {hasChildren && (
          <section className={card + " flex flex-col gap-3"}>
            <h3 className="text-[16px] font-semibold text-ink">{t("portal.guardians")}</h3>
            <p className="text-[13px] text-ink-secondary">{t("public.guardiansHint")}</p>
            {guardians.map((g, i) => {
              const set = (patch: Partial<Guardian>) => setGuardians((x) => x.map((y, j) => (j === i ? { ...y, ...patch } : y)));
              return (
                <div key={i} className="grid gap-2 rounded-lg border border-mist p-3 sm:grid-cols-2">
                  <input required aria-required="true" placeholder={`${t("portal.guardianName")} *`} value={g.name} onChange={(e) => set({ name: e.target.value })} className={inputClass} />
                  <input type="email" required placeholder={t("portal.guardianEmail") + " *"} value={g.email} onChange={(e) => set({ email: e.target.value })} className={inputClass} />
                  <input required={!!gq("relationship")?.required} placeholder={gq("relationship") ? `${gLabel(gq("relationship")!)}${gq("relationship")!.required ? " *" : ""}` : t("portal.guardianRelationship")} value={g.relationship} onChange={(e) => set({ relationship: e.target.value })} className={inputClass} />
                  <input type="tel" required={!!gq("phone")?.required} placeholder={gq("phone") ? `${gLabel(gq("phone")!)}${gq("phone")!.required ? " *" : ""}` : t("portal.guardianPhone")} value={g.phone} onChange={(e) => set({ phone: e.target.value })} className={inputClass} />
                  {guardianInputs(g.extra, (extra) => set({ extra }))}
                  <button type="button" onClick={() => setGuardians((x) => x.filter((_, j) => j !== i))} className="justify-self-start text-[14px] text-red-600">
                    {t("portal.remove")}
                  </button>
                </div>
              );
            })}
            <div>
              <button type="button" onClick={() => setGuardians((x) => [...x, { name: "", email: "", phone: "", relationship: "" }])} className={btn}>
                {t("portal.addGuardian")}
              </button>
            </div>
          </section>
        )}

        {persons.length > 0 && (<>
        <label className="text-[13px] text-ink-secondary">
          {t("portal.note")}
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} className={inputClass + " mt-1"} />
        </label>
        {prices.some((x) => x != null) && <p className="text-[16px] font-semibold text-ink">{t("portal.total", { price: String(total) })}</p>}
        {errors && (
          <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-[14px] text-red-700">
            <p className="font-medium">{t("public.fixErrors")}</p>
            <ul className="ml-5 list-disc">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-[12px] text-ink-secondary">{t("portal.requiredLegend")} {t("public.submitHint")}</p>
        <div>
          <button type="submit" disabled={busy} onClick={() => setTried(true)} className={btnPrimary}>
            {busy ? t("portal.loading") : t("public.submit")}
          </button>
        </div>
        </>)}
      </form>
      <OrgFooter org={org} label={t("portal.contact")} />
    </div>
  );
}
