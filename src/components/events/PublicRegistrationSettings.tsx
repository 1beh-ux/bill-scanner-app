"use client";

import { useState } from "react";
import EmbedSnippetDialog, { formSnippet } from "@/components/embed/EmbedSnippetDialog";
import { MarkdownEditor } from "@/components/registration/Markdown";

// Event settings -> "Registrace a členství" -> public page /r/<slug>
// (docs/registration-slice3-spec.md D): switch, slug, landing content
// (markdown: info, prices, rules). Off by default.
const inputClass =
  "w-full rounded-lg border border-mist bg-paper-2 px-3 py-2 text-[14px] text-ink focus:outline-none focus:ring-1 focus:ring-ember";
const btnPrimary = "rounded-lg bg-ember px-4 py-2 text-[14px] font-medium text-white hover:bg-ember-hover disabled:opacity-50";

export default function PublicRegistrationSettings({
  eventId,
  event,
  onSaved,
  t,
}: {
  eventId: string;
  event: { publicRegistration: boolean; publicSlug: string | null; landingContent: string | null; publicHideHeader: boolean; publicContactEmail?: string | null; publicAudience?: string | null; detailsAfterAcceptance?: boolean; kind?: string; publicBaseUrl?: string | null; publicEmbedOrigins?: string[]; publicTitle?: string | null; name?: string; membershipYear?: number | null };
  onSaved: () => void;
  t: (key: string, vars?: Record<string, string>) => string;
}) {
  const [on, setOn] = useState(event.publicRegistration);
  const [slug, setSlug] = useState(event.publicSlug ?? "");
  const [embedOpen, setEmbedOpen] = useState(false);
  const [content, setContent] = useState(event.landingContent ?? "");
  // The name parents see in the portal and on this page (2026-11-29); empty = the default.
  const [title, setTitle] = useState(event.publicTitle ?? "");
  const [hideHeader, setHideHeader] = useState(event.publicHideHeader);
  const [contact, setContact] = useState(event.publicContactEmail ?? "");
  const [audience, setAudience] = useState(event.publicAudience ?? "any");
  const [later, setLater] = useState(!!event.detailsAfterAcceptance);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function save() {
    if (on && !slug.trim()) return setMessage(t("publicSettings.slugRequired"));
    setSaving(true);
    setMessage(null);
    const res = await fetch(`/api/events/${eventId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ publicRegistration: on, publicSlug: slug.trim() || null, publicTitle: title.trim() || null, landingContent: content, publicHideHeader: hideHeader, publicContactEmail: contact.trim() || null, ...(event.kind !== "public_event" && { publicAudience: audience, detailsAfterAcceptance: later }) }),
    });
    setSaving(false);
    const err = res.ok ? null : ((await res.json().catch(() => ({}))) as { error?: string }).error;
    setMessage(res.ok ? t("portalSettings.saved") : err === "bad_email" ? t("publicSettings.contactInvalid") : err === "slug_taken" ? t("publicSettings.slugTaken") : err === "bad_slug" ? t("publicSettings.slugInvalid") : t("registrationSettings.saveFailed"));
    if (res.ok) onSaved();
  }

  // Server base URL (custom domain), so the shared link is right even when the admin is on run.app.
  const base = event.publicBaseUrl || (typeof window !== "undefined" ? window.location.origin : null);
  const url = slug.trim() && base ? `${base}/r/${slug.trim()}` : null;

  return (
    <div className="flex max-w-xl flex-col gap-3">
      {/* R4-7 (audit2): a ticket sale is not a family registration -- its own wording. */}
      <h4 className="text-[14px] font-semibold text-ink">{t(event.kind === "public_event" ? "publicSettings.titleTickets" : "publicSettings.title")}</h4>
      <label className="flex items-center gap-2 text-[14px] text-ink">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="h-4 w-4 accent-ember" />
        {t("publicSettings.on")}
      </label>
      <span className="-mt-2 text-[11.5px] text-ink-secondary">{t(event.kind === "public_event" ? "publicSettings.onHintTickets" : "publicSettings.onHint")}</span>
      <label className="text-[13px] text-ink-secondary">
        {t("publicSettings.slug")}
        <input value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} placeholder="clenstvi-2026" className={inputClass + " mt-1"} />
        {url && event.publicRegistration && event.publicSlug === slug.trim() && (
          <a href={url} target="_blank" rel="noreferrer" className="mt-1 block break-all text-[12px] text-ember hover:underline">
            {url}
          </a>
        )}
        {url && event.publicRegistration && event.publicSlug === slug.trim() && base && (
          <button type="button" onClick={() => setEmbedOpen(true)} className="mt-1 block text-[12.5px] text-ember hover:underline">
            {t("embed.formButton")}
          </button>
        )}
        {embedOpen && base && (
          <EmbedSnippetDialog
            title={t("embed.formButton")}
            snippet={formSnippet(base, slug.trim())}
            previewUrl={`${base}/r/${slug.trim()}?embed=1`}
            origins={event.publicEmbedOrigins ?? []}
            onClose={() => setEmbedOpen(false)}
            t={t}
          />
        )}
        {/* The link's domain comes from Organizace -> Připojení -> Veřejné adresy (only admins see this component). */}
        <span className="mt-1 block text-[11.5px]">
          {t("publicSettings.hostHint")}{" "}
          <a href="/connections" className="text-ember hover:underline">
            {t("publicSettings.hostHintLink")}
          </a>
        </span>
      </label>
      <label className="text-[13px] text-ink-secondary">
        {t("publicSettings.publicTitle")}
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={event.kind === "membership" ? t("portal.membership", { year: String(event.membershipYear ?? "") }) : (event.name ?? "")} className={inputClass + " mt-1"} />
        <span className="mt-1 block text-[11.5px]">{t("publicSettings.publicTitleHint")}</span>
      </label>
      <label className="text-[13px] text-ink-secondary">
        {t("publicSettings.landing")}
        <MarkdownEditor value={content} onChange={setContent} rows={8} className={inputClass + " font-mono text-[13px]"} t={t} />
        <span className="mt-1 block text-[11.5px]">{t("publicSettings.landingHint")}</span>
      </label>
      {event.kind !== "public_event" && (
        <label className="text-[13px] text-ink-secondary">
          {t("publicSettings.audience")}
          <select value={audience} onChange={(e) => setAudience(e.target.value)} className={inputClass + " mt-1"}>
            {["children", "children_adults", "any"].map((a) => (
              <option key={a} value={a}>{t(`publicSettings.audience.${a}`)}</option>
            ))}
          </select>
        </label>
      )}
      {event.kind !== "public_event" && (
        <>
          <label className="flex items-center gap-2 text-[14px] text-ink">
            <input type="checkbox" checked={later} onChange={(e) => setLater(e.target.checked)} className="h-4 w-4 accent-ember" />
            {t("publicSettings.detailsLater")}
          </label>
          <span className="-mt-2 text-[11.5px] text-ink-secondary">{t("publicSettings.detailsLaterHint")}</span>
        </>
      )}
      <label className="flex items-center gap-2 text-[14px] text-ink">
        <input type="checkbox" checked={hideHeader} onChange={(e) => setHideHeader(e.target.checked)} className="h-4 w-4 accent-ember" />
        {t("publicSettings.hideHeader")}
      </label>
      <span className="-mt-2 text-[11.5px] text-ink-secondary">{t("publicSettings.hideHeaderHint")}</span>
      <label className="text-[13px] text-ink-secondary">
        {t("publicSettings.contact")}
        <input type="email" value={contact} onChange={(e) => setContact(e.target.value)} className={inputClass + " mt-1"} />
        <span className="mt-1 block text-[11.5px]">{t("publicSettings.contactHint")}</span>
      </label>
      {message && <p className="text-[13px] text-ink">{message}</p>}
      <div className="flex justify-end">
        <button type="button" onClick={save} disabled={saving} className={btnPrimary}>
          {t("common.save")}
        </button>
      </div>
    </div>
  );
}
