"use client";

import { useEffect, useState } from "react";
import EmailTemplateAdmin from "@/components/health/EmailTemplateAdmin";
import { CHECK_INTERVALS_MIN } from "@/lib/bank/check-schedule";
import { MAX_PER_ORDER_LIMIT, TICKET_TEXT_KEYS, TICKET_TEXT_MAX, orderVs, type TicketSettings as Settings, type TicketType } from "@/lib/tickets";
import { TICKET_TABLE_PURPOSE_KEY, TICKET_CANCEL_PURPOSE_KEY, TICKET_DOCUMENT_PURPOSE_KEY, TICKET_ORDER_PURPOSE_KEY, TICKET_REMINDER_PURPOSE_KEY, TICKET_SEND_PURPOSE_KEY } from "@/lib/email-template-purpose-keys";

// Nastavení akce -> Vstupenky (public events, docs/public-event-tickets-spec.md): price types with
// limits, order limits, VS, sales end, payment account + Fio check, the portal, the door link.
// 2026-12-18: a sub-menu (one part at a time, like Pošta); the public form's texts are under Veřejná stránka
// (TicketTextsSettings) and the e-mails + the ticket itself under Pošta (TicketMailItems).
// part: which of them this instance shows (one component, one loaded state).
type T = (key: string, vars?: Record<string, string>) => string;
type View = {
  types: TicketType[];
  settings: Settings;
  registrationDeadline: string;
  location: string;
  portalInfo: string;
  accountNumber: string;
  bankCode: string;
  bankCheckEnabled: boolean;
  bankCheckIntervalMin: number;
  bankAccountId: string | null;
  portalOpen: boolean;
  senderEmail: string | null;
  ready?: { account: boolean; sender: boolean };
  scanLink: string | null;
};
type Row = { key: string; label: string; priceCzk: string; capacity: string };

const inputClass = "w-full rounded-lg border border-mist bg-paper-2 px-3 py-2 text-[14px] text-ink focus:outline-none focus:ring-1 focus:ring-ember";
const btnPrimary = "rounded-lg bg-ember px-4 py-2 text-[14px] font-medium text-white hover:bg-ember-hover disabled:opacity-50";
const btn = "rounded-lg border border-mist bg-paper px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2 disabled:opacity-50";
const h3 = "mb-2 text-[15px] font-semibold text-ink";
const label = "text-[13px] text-ink-secondary";
const norm = (s: string) => s.replace(/\s/g, "");
const num = (s: string) => (s.trim() === "" ? null : Number(s));

// part (2026-12-19, the two-level settings menu): types / limits / questions (Prodej → Vstupenky), account / unpaid
// (Platby), portal, door (Provoz → U vchodu), copy + ticket (Komunikace), texts (Veřejná stránka).
export default function TicketSettings({ eventId, isAdmin, t, part = "types" }: { eventId: string; isAdmin: boolean; t: T; part?: "types" | "tables" | "limits" | "questions" | "account" | "unpaid" | "portal" | "door" | "copy" | "texts" | "ticket" }) {
  const [view, setView] = useState<View | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [form, setForm] = useState({ maxPerOrder: "10", totalCapacity: "", vsPrefix: "", registrationDeadline: "", location: "", portalInfo: "", accountNumber: "", bankCode: "", bankCheckEnabled: false, bankAccountId: "", portalOpen: false, bankCheckIntervalMin: 30, remindAfterDays: "", cancelAfterDays: "" });
  const [bankAccounts, setBankAccounts] = useState<{ id: string; label: string; accountNumber?: string; last4?: string; bankCode: string; tokenSetAt?: string | null; tokenSet?: boolean }[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [docLink, setDocLink] = useState("");
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [showLeft, setShowLeft] = useState(true);
  const [organizerEmails, setOrganizerEmails] = useState("");
  // Otázky ve formuláři: the event's ticket-form fields (read from the orders view, which lists them).
  const [questions, setQuestions] = useState<{ key: string; label: string }[] | null>(null);
  useEffect(() => {
    if (part !== "questions") return;
    fetch(`/api/events/${eventId}/tickets`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setQuestions(d?.fields ?? []))
      .catch(() => setQuestions([]));
  }, [eventId, part]);
  const [organizerCopy, setOrganizerCopy] = useState<Record<string, "copy" | "notice">>({});
  // Stoly (2026-12-22): on/off, count, places per table, which types are places at a table.
  const [tables, setTables] = useState({ on: false, count: "20", size: "6", own: "", types: [] as string[] });

  function apply(v: View) {
    setView(v);
    setTexts(v.settings.texts);
    setShowLeft(v.settings.showLeft);
    setOrganizerEmails(v.settings.organizerEmails.join(", "));
    setOrganizerCopy(v.settings.organizerCopy);
    const tb = v.settings.tables;
    setTables(tb ? { on: true, count: String(tb.count), size: String(tb.size), own: tb.own ? String(tb.own) : "", types: tb.types } : { on: false, count: "20", size: "6", own: "", types: [] });
    setDocLink(v.settings.docTemplate ? `https://drive.google.com/open?id=${v.settings.docTemplate}` : "");
    setRows(v.types.length ? v.types.map((x) => ({ key: x.key, label: x.label, priceCzk: String(x.priceCzk), capacity: x.capacity ? String(x.capacity) : "" })) : [{ key: "", label: t("ticketSettings.defaultType"), priceCzk: "", capacity: "" }]);
    setForm({
      maxPerOrder: String(v.settings.maxPerOrder),
      totalCapacity: v.settings.totalCapacity ? String(v.settings.totalCapacity) : "",
      vsPrefix: v.settings.vsPrefix,
      registrationDeadline: v.registrationDeadline,
      location: v.location,
      portalInfo: v.portalInfo,
      accountNumber: v.accountNumber,
      bankCode: v.bankCode,
      bankCheckEnabled: v.bankCheckEnabled,
      bankCheckIntervalMin: v.bankCheckIntervalMin,
      bankAccountId: v.bankAccountId ?? "",
      portalOpen: v.portalOpen,
      remindAfterDays: v.settings.remindAfterDays ? String(v.settings.remindAfterDays) : "",
      cancelAfterDays: v.settings.cancelAfterDays ? String(v.settings.cancelAfterDays) : "",
    });
  }

  useEffect(() => {
    fetch(`/api/events/${eventId}/tickets/settings`)
      .then((r) => (r.ok ? r.json() : null))
      .then((v) => v && apply(v))
      .catch(() => {});
    fetch("/api/bank-accounts")
      .then((r) => (r.ok ? r.json() : { accounts: [] }))
      .then((d) => setBankAccounts(d.accounts ?? []))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  // Only the organization's connected Fio accounts equal to the payment account qualify.
  const matching = bankAccounts.filter((a) => (a.tokenSetAt || a.tokenSet) && (a.accountNumber ? a.accountNumber === norm(form.accountNumber) : a.last4 === norm(form.accountNumber).slice(-4)) && a.bankCode === norm(form.bankCode));
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  async function patch(body: object) {
    setSaving(true);
    setMessage(null);
    const res = await fetch(`/api/events/${eventId}/tickets/settings`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setSaving(false);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setMessage({ ok: false, text: t(`ticketSettings.error.${data.error ?? "failed"}`, { name: data.name ?? "" }) });
    apply(data);
    setMessage({ ok: true, text: t("ticketSettings.saved") });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    patch({
      types: rows.map((r) => ({ key: r.key, label: r.label, priceCzk: num(r.priceCzk), capacity: num(r.capacity) })),
      maxPerOrder: num(form.maxPerOrder),
      totalCapacity: num(form.totalCapacity),
      vsPrefix: form.vsPrefix.trim(),
      registrationDeadline: form.registrationDeadline,
      portalInfo: form.portalInfo,
      accountNumber: form.accountNumber,
      bankCode: form.bankCode,
      bankCheckEnabled: form.bankCheckEnabled && !!form.bankAccountId,
      bankCheckIntervalMin: form.bankCheckIntervalMin,
      bankAccountId: form.bankAccountId || null,
      portalOpen: form.portalOpen,
      showLeft,
      remindAfterDays: num(form.remindAfterDays),
      cancelAfterDays: num(form.cancelAfterDays),
    });
  }

  async function preview() {
    const res = await fetch(`/api/events/${eventId}/tickets/preview`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    if (!res.ok) return setMessage({ ok: false, text: t("ticketSettings.previewFailed") });
    window.open(URL.createObjectURL(await res.blob()), "_blank");
  }

  // Each part saves the whole form (all parts share one state), its own Save button under it.
  const panel = (inner: React.ReactNode) => (
    <form onSubmit={save} className="flex max-w-3xl flex-col gap-6">
      {inner}
      {isAdmin && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={saving} className={btnPrimary}>
            {t("common.save")}
          </button>
          {message && <span className={"text-[13px] " + (message.ok ? "text-pine" : "text-red-600")}>{message.text}</span>}
        </div>
      )}
    </form>
  );

  if (!view) return <p className="text-[13px] text-ink-secondary">{t("common.loading")}</p>;

  if (part === "texts")
    return (
      <div className="flex max-w-3xl flex-col gap-3">
        {/* The public form's own wording: empty = the default text (shown grey). */}
        <section className="flex max-w-2xl flex-col gap-3">
          <h3 className={h3}>{t("ticketSettings.textsTitle")}</h3>
          <p className="-mt-1 text-[12px] text-ink-secondary">{t("ticketSettings.textsHint")}</p>
          {TICKET_TEXT_KEYS.map((k, i) => {
            const long = ["payHint", "emailHint", "checkHint", "paidNow", "doneFree", "soldOut", "notReady", "tablesInfo", "tablesInfoShared"].includes(k);
            const props = {
              value: texts[k] ?? "",
              onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setTexts((x) => ({ ...x, [k]: e.target.value })),
              placeholder: t(`ticketForm.${k}`),
              maxLength: TICKET_TEXT_MAX,
              disabled: !isAdmin,
              className: inputClass,
            };
            return (
              <div key={k}>
                {i === TICKET_TEXT_KEYS.indexOf("doneTitle") && <p className="mb-2 mt-2 text-[13px] font-semibold text-ink">{t("ticketSettings.textsAfter")}</p>}
                {long ? <textarea rows={2} {...props} /> : <input {...props} />}
                {/* The default stays readable while typing (the placeholder disappears). */}
                <p className="mt-0.5 text-[11.5px] text-ink-secondary">{t("ticketSettings.textDefault", { text: t(`ticketForm.${k}`) })}</p>
              </div>
            );
          })}
          {isAdmin && (
            <button type="button" onClick={() => patch({ texts, showLeft })} disabled={saving} className={btnPrimary + " self-start"}>
              {t("common.save")}
            </button>
          )}
        </section>
        {message && <span className={"text-[13px] " + (message.ok ? "text-pine" : "text-red-600")}>{message.text}</span>}
      </div>
    );

  if (part === "ticket")
    return (
      <div className="flex max-w-3xl flex-col gap-2">
        <h3 className={h3}>{t("ticketSettings.tplTicket")}</h3>
        <div>
          <p className="mb-2 text-[12px] text-ink-secondary">{t("ticketSettings.tplTicketHint")}</p>
          {/* Google Doc template (logo, fonts, design) wins over the text one when set. */}
          <label className={label}>
            {t("ticketSettings.docTemplate")}
            <div className="mt-1 flex gap-2">
              <input value={docLink} onChange={(e) => setDocLink(e.target.value)} disabled={!isAdmin} placeholder="https://docs.google.com/… (dokument nebo prezentace)" className={inputClass} />
              {isAdmin && (
                <button type="button" onClick={() => patch({ docTemplate: docLink })} disabled={saving} className={btn}>
                  {t("common.save")}
                </button>
              )}
            </div>
          </label>
          <p className="mb-3 mt-1 text-[12px] text-ink-secondary">{t("ticketSettings.docTemplateHint")}</p>
          {!view.settings.docTemplate && <EmailTemplateAdmin scope="event" eventId={eventId} purposeKey={TICKET_DOCUMENT_PURPOSE_KEY} label={t("ticketSettings.tplTicket")} bodyOnly />}
          <button type="button" onClick={preview} className={btn + " mt-2"}>
            {t("ticketSettings.previewPdf")}
          </button>
        </div>
        {message && <span className={"text-[13px] " + (message.ok ? "text-pine" : "text-red-600")}>{message.text}</span>}
      </div>
    );

  // The parts of the sub-menu.
  const typesPart = (
    <>
      <section>
        <h3 className={h3}>{t("ticketSettings.typesTitle")}</h3>
        <p className="mb-2 text-[12px] text-ink-secondary">{t("ticketSettings.typesHint")}</p>
        <div className="flex flex-col gap-2">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
              <label className={label}>
                {i === 0 && t("ticketSettings.typeLabel")}
                <input value={r.label} onChange={(e) => setRows((p) => p.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} disabled={!isAdmin} className={inputClass + " mt-1"} />
              </label>
              <label className={label}>
                {i === 0 && t("ticketSettings.typePrice")}
                <input type="number" min={0} value={r.priceCzk} onChange={(e) => setRows((p) => p.map((x, j) => (j === i ? { ...x, priceCzk: e.target.value } : x)))} disabled={!isAdmin} className={inputClass + " mt-1"} />
              </label>
              <label className={label}>
                {i === 0 && t("ticketSettings.typeCapacity")}
                <input type="number" min={1} value={r.capacity} placeholder={t("ticketSettings.unlimited")} onChange={(e) => setRows((p) => p.map((x, j) => (j === i ? { ...x, capacity: e.target.value } : x)))} disabled={!isAdmin} className={inputClass + " mt-1"} />
              </label>
              <button type="button" onClick={() => setRows((p) => p.filter((_, j) => j !== i))} disabled={!isAdmin || rows.length === 1} className={btn + " mb-0.5"} aria-label={t("ticketSettings.removeType")}>
                ✕
              </button>
            </div>
          ))}
        </div>
        {isAdmin && (
          <button type="button" onClick={() => setRows((p) => [...p, { key: "", label: "", priceCzk: "", capacity: "" }])} className={btn + " mt-2"}>
            {t("ticketSettings.addType")}
          </button>
        )}
      </section>
    </>
  );
  const limitsPart = (
    <>
      <h3 className={h3}>{t("ticketSettings.limitsTitle")}</h3>
      <section className="grid gap-3 sm:grid-cols-3">
        <label className={label}>
          {t("ticketSettings.maxPerOrder")}
          <input type="number" min={1} max={MAX_PER_ORDER_LIMIT} value={form.maxPerOrder} onChange={(e) => set({ maxPerOrder: e.target.value })} disabled={!isAdmin} className={inputClass + " mt-1"} />
        </label>
        <label className={label}>
          {t("ticketSettings.totalCapacity")}
          <input type="number" min={1} value={form.totalCapacity} placeholder={t("ticketSettings.unlimited")} onChange={(e) => set({ totalCapacity: e.target.value })} disabled={!isAdmin} className={inputClass + " mt-1"} />
        </label>
        <label className={label}>
          {t("ticketSettings.salesEnd")}
          <input type="date" value={form.registrationDeadline} onChange={(e) => set({ registrationDeadline: e.target.value })} disabled={!isAdmin} className={inputClass + " mt-1"} />
        </label>
      </section>
      <label className="flex items-center gap-2 text-[14px] text-ink">
        <input type="checkbox" checked={showLeft} onChange={(e) => setShowLeft(e.target.checked)} disabled={!isAdmin} className="h-4 w-4 accent-ember" />
        {t("ticketSettings.showLeft")}
      </label>
    </>
  );
  const payPart = (
    <section className="flex flex-col gap-3">
      <h3 className={h3}>{t("ticketSettings.paymentTitle")}</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={label + " sm:col-span-2"}>
          {t("feeSettings.bankAccountLabel")}
          <input value={form.accountNumber} onChange={(e) => set({ accountNumber: e.target.value })} disabled={!isAdmin} className={inputClass + " mt-1"} />
        </label>
        <label className={label}>
          {t("feeSettings.bankCodeLabel")}
          <input value={form.bankCode} onChange={(e) => set({ bankCode: e.target.value })} disabled={!isAdmin} className={inputClass + " mt-1"} />
        </label>
        <label className={label}>
          {t("ticketSettings.vsPrefix")}
          <input value={form.vsPrefix} onChange={(e) => set({ vsPrefix: e.target.value.replace(/\D/g, "").slice(0, 6) })} disabled={!isAdmin} className={inputClass + " mt-1"} />
        </label>
        <p className="self-end pb-2 text-[12px] text-ink-secondary sm:col-span-2">{t("ticketSettings.vsPreview", { a: orderVs(form.vsPrefix || "0", 1), b: orderVs(form.vsPrefix || "0", 2) })}</p>
      </div>
      <label className="flex items-center gap-2 text-[14px] text-ink">
        <input type="checkbox" checked={form.bankCheckEnabled} onChange={(e) => set({ bankCheckEnabled: e.target.checked })} disabled={!isAdmin || (!matching.length && !form.bankCheckEnabled)} className="h-4 w-4 accent-ember" />
        {t("ticketSettings.bankCheck")}
      </label>
      {matching.length > 0 ? (
        form.bankCheckEnabled && (
          <select value={form.bankAccountId} onChange={(e) => set({ bankAccountId: e.target.value })} disabled={!isAdmin} className={inputClass}>
            <option value="">{t("bankCheck.pickAccount")}</option>
            {matching.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} ({a.accountNumber ?? `…${a.last4}`}/{a.bankCode})
              </option>
            ))}
          </select>
        )
      ) : (
        <span className="text-[12px] text-ink-secondary">{t("bankCheck.noMatchingAccount")}</span>
      )}
      {form.bankCheckEnabled && (
        <label className={label}>
          {t("ticketSettings.bankCheckInterval")}
          <select value={form.bankCheckIntervalMin} onChange={(e) => set({ bankCheckIntervalMin: Number(e.target.value) })} disabled={!isAdmin} className={inputClass + " mt-1"}>
            {CHECK_INTERVALS_MIN.map((m) => (
              <option key={m} value={m}>{t("ticketSettings.everyMinutes", { n: String(m) })}</option>
            ))}
          </select>
          <span className="mt-1 block text-[11.5px]">{t("ticketSettings.bankCheckIntervalHint")}</span>
        </label>
      )}
      <p className="text-[12px] text-ink-secondary">{t("ticketSettings.bankCheckHint")}</p>
    </section>
  );
  // Unpaid orders (2026-12-18): the reminder e-mail (Pošta → Vstupenky) and the automatic cancel.
  const unpaidPart = (
    <section className="flex flex-col gap-3">
      <h3 className={h3}>{t("ticketSettings.unpaidTitle")}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          {t("ticketSettings.remindAfter")}
          <input type="number" min={1} max={60} value={form.remindAfterDays} placeholder={t("ticketSettings.never")} onChange={(e) => set({ remindAfterDays: e.target.value })} disabled={!isAdmin} className={inputClass + " mt-1"} />
        </label>
        <label className={label}>
          {t("ticketSettings.cancelAfter")}
          <input type="number" min={1} max={90} value={form.cancelAfterDays} placeholder={t("ticketSettings.never")} onChange={(e) => set({ cancelAfterDays: e.target.value })} disabled={!isAdmin} className={inputClass + " mt-1"} />
        </label>
      </div>
      <p className="text-[12px] text-ink-secondary">{t("ticketSettings.unpaidHint")}</p>
    </section>
  );
  const portalPart = (
    <section className="flex flex-col gap-2">
      <h3 className={h3}>{t("ticketSettings.portalTitle")}</h3>
      <label className="flex items-center gap-2 text-[14px] text-ink">
        <input type="checkbox" checked={form.portalOpen} onChange={(e) => set({ portalOpen: e.target.checked })} disabled={!isAdmin} className="h-4 w-4 accent-ember" />
        {t("ticketSettings.portalOpen")}
      </label>
      <label className={label}>
        {t("ticketSettings.portalInfo")}
        <textarea rows={3} value={form.portalInfo} onChange={(e) => set({ portalInfo: e.target.value })} disabled={!isAdmin} className={inputClass + " mt-1"} />
      </label>
      <p className="text-[12px] text-ink-secondary">{t("ticketSettings.publicPageHint")}</p>
    </section>
  );
  const scanPart = (
    <section className="flex flex-col gap-2">
      <h3 className={h3}>{t("ticketSettings.scanTitle")}</h3>
      <p className="text-[12px] text-ink-secondary">{t("ticketSettings.scanHint")}</p>
      {view.scanLink ? (
        <div className="flex flex-wrap items-center gap-2">
          <code className="break-all rounded bg-paper-2 px-2 py-1 text-[12px]">{view.scanLink}</code>
          <button type="button" className={btn} onClick={() => navigator.clipboard?.writeText(view.scanLink!).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {})}>
            {copied ? t("ticketSettings.copied") : t("ticketSettings.copy")}
          </button>
          {isAdmin && (
            <>
              <button type="button" className={btn} disabled={saving} onClick={() => patch({ scanLink: "new" })}>{t("ticketSettings.scanNew")}</button>
              <button type="button" className={btn} disabled={saving} onClick={() => patch({ scanLink: "revoke" })}>{t("ticketSettings.scanRevoke")}</button>
            </>
          )}
        </div>
      ) : (
        isAdmin && <button type="button" className={btn + " self-start"} disabled={saving} onClick={() => patch({ scanLink: "new" })}>{t("ticketSettings.scanCreate")}</button>
      )}
    </section>
  );

  // Copies for the organizers (2026-12-18): who, and per ticket e-mail what they get.
  const tablesPart = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        patch({ tables: tables.on ? { count: Number(tables.count), size: Number(tables.size), own: tables.own ? Number(tables.own) : null, types: tables.types } : null });
      }}
      className="flex max-w-3xl flex-col gap-3"
    >
      <h3 className={h3}>{t("ticketTables.settingsTitle")}</h3>
      <p className="-mt-1 text-[12px] text-ink-secondary">{t("ticketTables.settingsHint")}</p>
      <label className="flex items-center gap-2 text-[14px] text-ink">
        <input type="checkbox" checked={tables.on} onChange={(e) => setTables({ ...tables, on: e.target.checked })} disabled={!isAdmin} className="h-4 w-4 accent-ember" />
        {t("ticketTables.on")}
      </label>
      {tables.on && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>
              {t("ticketTables.count")}
              <input type="number" min={1} max={500} value={tables.count} onChange={(e) => setTables({ ...tables, count: e.target.value })} disabled={!isAdmin} className={inputClass + " mt-1"} />
            </label>
            <label className={label}>
              {t("ticketTables.size")}
              <input type="number" min={1} max={50} value={tables.size} onChange={(e) => setTables({ ...tables, size: e.target.value })} disabled={!isAdmin} className={inputClass + " mt-1"} />
            </label>
            <label className={label + " sm:col-span-2"}>
              {t("ticketTables.own")}
              <input type="number" min={1} max={Number(tables.count) || 500} value={tables.own} onChange={(e) => setTables({ ...tables, own: e.target.value })} disabled={!isAdmin} placeholder="—" className={inputClass + " mt-1 sm:w-40"} />
              <span className="mt-1 block text-[12px]">{t("ticketTables.ownHint", { size: tables.size || "6" })}</span>
            </label>
          </div>
          <fieldset className="flex flex-col gap-1">
            <legend className={label + " mb-1"}>{t("ticketTables.types")}</legend>
            {(view?.types ?? []).map((ty) => (
              <label key={ty.key} className="flex items-center gap-2 text-[14px] text-ink">
                <input type="checkbox" checked={tables.types.includes(ty.key)} onChange={(e) => setTables({ ...tables, types: e.target.checked ? [...tables.types, ty.key] : tables.types.filter((k) => k !== ty.key) })} disabled={!isAdmin} className="h-4 w-4 accent-ember" />
                {ty.label} <span className="text-ink-secondary">({ty.priceCzk} Kč)</span>
              </label>
            ))}
          </fieldset>
          <p className="text-[12px] text-ink-secondary">{t("ticketTables.capacityHint", { n: String((Number(tables.count) || 0) * (Number(tables.size) || 0)) })}</p>
        </>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {isAdmin && <button type="submit" disabled={saving || (tables.on && !tables.types.length)} className={btnPrimary}>{t("common.save")}</button>}
        <a href={`/events/${eventId}/tickets/tables`} className="text-[13px] text-ember hover:underline">{t("ticketTables.open")} →</a>
        {message && <span className={"text-[13px] " + (message.ok ? "text-pine" : "text-red-600")}>{message.text}</span>}
      </div>
    </form>
  );
  const copyPart = (
    <section className="flex max-w-3xl flex-col gap-3">
      <h3 className={h3}>{t("ticketSettings.copyTitle")}</h3>
      <p className="-mt-1 text-[12px] text-ink-secondary">{t("ticketSettings.copyHint")}</p>
      <label className={label}>
        {t("ticketSettings.copyEmails")}
        <input value={organizerEmails} onChange={(e) => setOrganizerEmails(e.target.value)} disabled={!isAdmin} placeholder="pokladna@example.cz, vedouci@example.cz" className={inputClass + " mt-1"} />
      </label>
      <div className="flex flex-col gap-2">
        {([
          [TICKET_ORDER_PURPOSE_KEY, "tplOrderShort"],
          [TICKET_REMINDER_PURPOSE_KEY, "tplReminderShort"],
          [TICKET_SEND_PURPOSE_KEY, "tplSendShort"],
          [TICKET_CANCEL_PURPOSE_KEY, "tplCancelShort"],
          [TICKET_TABLE_PURPOSE_KEY, "tplTableShort"],
        ] as const).map(([key, l]) => (
          <label key={key} className="flex flex-wrap items-center gap-2 text-[14px] text-ink">
            <span className="w-56">{t(`ticketSettings.${l}`)}</span>
            <select
              value={organizerCopy[key] ?? ""}
              disabled={!isAdmin}
              onChange={(e) => {
                const next = { ...organizerCopy };
                if (e.target.value) next[key] = e.target.value as "copy" | "notice";
                else delete next[key];
                setOrganizerCopy(next);
              }}
              className="rounded-lg border border-mist bg-paper-2 px-2 py-1 text-[13px]"
            >
              <option value="">{t("automation.ccNone")}</option>
              <option value="copy">{t("automation.ccCopy")}</option>
              <option value="notice">{t("automation.ccNotice")}</option>
            </select>
          </label>
        ))}
      </div>
      {isAdmin && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => patch({ organizerEmails, organizerCopy })} disabled={saving} className={btnPrimary}>
            {t("common.save")}
          </button>
          {message && <span className={"text-[13px] " + (message.ok ? "text-pine" : "text-red-600")}>{message.text}</span>}
        </div>
      )}
    </section>
  );

  // The ticket form's own questions live in Pole (2026-12-19): listed here, edited there.
  const questionsPart = (
    <section className="flex flex-col gap-2">
      <h3 className={h3}>{t("ticketSettings.questionsTitle")}</h3>
      <p className="text-[12px] text-ink-secondary">{t("ticketSettings.questionsHint")}</p>
      {questions === null ? (
        <p className="text-[13px] text-ink-secondary">{t("common.loading")}</p>
      ) : questions.length ? (
        <ul className="list-disc pl-5 text-[14px] text-ink">
          {questions.map((q) => (
            <li key={q.key}>{q.label}</li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-ink-secondary">{t("ticketSettings.questionsNone")}</p>
      )}
      <a href={`/fields?tab=form&event=${eventId}`} className="self-start text-[13px] text-ember hover:underline">
        {t("ticketSettings.questionsEdit")} →
      </a>
    </section>
  );
  // What's missing to sell, with a link to where it's fixed.
  const warnings = (
    <>
      {!(view.ready?.sender ?? !!view.senderEmail) && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
          {t("ticketSettings.noSender")}{" "}
          <a href={`/events/${eventId}?tab=posta#tpl-schranka`} className="underline">{t("ticketSettings.fixHere")}</a>
        </p>
      )}
      {view.ready && !view.ready.account && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
          {t("ticketSettings.noAccount")}{" "}
          <a href={`/events/${eventId}?tab=platba`} className="underline">{t("ticketSettings.fixHere")}</a>
        </p>
      )}
    </>
  );

  // Each part is one item of the settings' sub-menu (2026-12-19, two-level menu); the sale parts show what's missing.
  if (part === "portal") return panel(portalPart);
  if (part === "door") return scanPart;
  if (part === "copy") return copyPart;
  if (part === "tables") return tablesPart;
  if (part === "questions") return questionsPart;
  const body = part === "limits" ? limitsPart : part === "account" ? payPart : part === "unpaid" ? unpaidPart : typesPart;
  return (
    <div className="flex flex-col gap-4">
      {warnings}
      {panel(body)}
    </div>
  );
}
