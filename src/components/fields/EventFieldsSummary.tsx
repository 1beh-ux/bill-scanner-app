"use client";

import { useEffect, useState } from "react";

// Nastavení akce → Pole akce (2026-12-19): with Pole on, the event's fields are edited there (Pole → Údaje with this
// event picked), so this item only says what the event uses and links there -- one place for fields.
type T = (key: string, vars?: Record<string, string>) => string;
type Field = { key: string; label: string; kind: string; isFromTemplate: boolean; surfaces: string[] };

export default function EventFieldsSummary({ eventId, t }: { eventId: string; t: T }) {
  const [fields, setFields] = useState<Field[] | null>(null);
  useEffect(() => {
    fetch(`/api/events/${eventId}/participant-fields`)
      .then((r) => (r.ok ? r.json() : []))
      .then(setFields)
      .catch(() => setFields([]));
  }, [eventId]);
  const own = (fields ?? []).filter((f) => f.kind === "custom");
  const eventOnly = own.filter((f) => !f.isFromTemplate);
  const inList = (fields ?? []).filter((f) => f.surfaces.includes("list"));
  const link = "text-[13px] text-ember hover:underline";
  return (
    <section className="flex max-w-3xl flex-col gap-3">
      <h3 className="text-[15px] font-semibold text-ink">{t("eventSettings.tabEventFields")}</h3>
      <p className="text-[13px] text-ink-secondary">{t("eventFields.movedHint")}</p>
      {fields === null ? (
        <p className="text-[13px] text-ink-secondary">{t("common.loading")}</p>
      ) : (
        <p className="text-[14px] text-ink">
          {t("eventFields.counts", { all: String(fields.length), own: String(own.length), eventOnly: String(eventOnly.length), list: String(inList.length) })}
        </p>
      )}
      {eventOnly.length > 0 && (
        <p className="text-[13px] text-ink-secondary">
          {t("eventFields.eventOnlyList")} {eventOnly.map((f) => f.label).join(", ")}
        </p>
      )}
      <div className="flex flex-wrap gap-4">
        <a href={`/fields?tab=data&event=${eventId}`} className={link}>{t("eventFields.openData")} →</a>
        <a href={`/fields?tab=form&event=${eventId}`} className={link}>{t("eventFields.openForm")} →</a>
        <a href={`/fields?tab=portal&event=${eventId}`} className={link}>{t("eventFields.openPortal")} →</a>
      </div>
    </section>
  );
}
