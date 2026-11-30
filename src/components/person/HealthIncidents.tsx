"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "@/lib/i18n";
import { type IncidentClientData } from "@/components/health/IncidentFormModal";
import IncidentDetailModal from "@/components/health/IncidentDetailModal";

// The health diary of a participant (moved unchanged from the Zdraví detail, 2026-11-30): incidents with their
// follow-ups, resolved / reopen, the detail modal. A new record opens the incident page (situation templates +
// the silhouette), as before.
type IncidentWithFollowUps = IncidentClientData & { resolvedAt: string | null; followUps: IncidentClientData[] };

function incidentMeta(inc: IncidentClientData): string {
  const parts: string[] = [];
  parts.push(new Date(inc.incidentDate).toLocaleDateString("cs-CZ"));
  if (inc.incidentTime) parts.push(inc.incidentTime);
  if (inc.tempC) parts.push(`${inc.tempC} °C`);
  if (inc.pillName) parts.push(inc.pillName);
  return parts.join(" · ");
}

export default function HealthIncidents({ eventId, participantId }: { eventId: string; participantId: string }) {
  const { t } = useTranslations();
  const router = useRouter();
  const [incidents, setIncidents] = useState<IncidentWithFollowUps[]>([]);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [detailIncident, setDetailIncident] = useState<IncidentClientData | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  async function loadIncidents() {
    const res = await fetch(`/api/participants/${participantId}/incidents`);
    if (res.ok) setIncidents(await res.json());
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadIncidents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [participantId]);
  async function setResolved(incidentId: string, resolved: boolean) {
    await fetch(`/api/incidents/${incidentId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resolved }) }).catch(() => null);
    loadIncidents();
  }
  function toggleCollapsed(id: string) {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  return (
    <>
      {<>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[16px] font-semibold text-ink">{t("incidentsPage.title")}</h2>
          <button onClick={() => router.push(`/events/${eventId}/health/participants/${participantId}/incident`)} className="text-[13px] text-ember hover:underline">
            {t("incidentsPage.addButton")}
          </button>
        </div>

        {incidents.some((i) => i.resolvedAt) && (
          <label className="mb-2 flex items-center gap-2 text-[13px] text-ink-secondary">
            <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} />
            {t("incidentsPage.showResolved", { n: String(incidents.filter((i) => i.resolvedAt).length) })}
          </label>
        )}
        {incidents.filter((i) => showResolved || !i.resolvedAt).length === 0 ? (
          <p className="text-[14px] text-ink-secondary">{incidents.length ? t("incidentsPage.noActive") : t("incidentsPage.empty")}</p>
        ) : (
          <div className="flex flex-col gap-2">
            {incidents.filter((i) => showResolved || !i.resolvedAt).map((inc) => (
              <div key={inc.id} className={"rounded-lg border p-2 " + (inc.resolvedAt ? "border-mist/60 opacity-70" : "border-red-300/70")}>
                <div
                  onClick={() => setDetailIncident(inc)}
                  className="flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-lg hover:bg-paper-2"
                >
                  <div className="text-[14px] text-ink">
                    <span className="mr-2 rounded-full bg-paper-2 px-2 py-0.5 text-[12px] text-ink-secondary">
                      {t(`incidentForm.category.${inc.category}`)}
                    </span>
                    {inc.bodyView && (
                      <span className="mr-2 rounded-full bg-paper-2 px-2 py-0.5 text-[12px] text-ink-secondary">
                        {t(inc.bodyView === "front" ? "bodyMap.front" : "bodyMap.back")}
                      </span>
                    )}
                    {inc.photoGcsPath && (
                      <span className="mr-2 text-[12px] text-ink-secondary" title={t("incidentForm.photoLabel")}>
                        📷
                      </span>
                    )}
                    {inc.actionSummary}
                    <div className="text-[12px] text-ink-secondary">{incidentMeta(inc)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {inc.resolvedAt && <span className="rounded-full bg-mist px-2 py-0.5 text-[12px] text-ink-secondary">✓ {t("incidentsPage.resolved")}</span>}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setResolved(inc.id, !inc.resolvedAt);
                      }}
                      className="text-[13px] text-ink-secondary hover:text-ink hover:underline"
                    >
                      {inc.resolvedAt ? t("incidentsPage.reopen") : t("incidentsPage.markResolved")}
                    </button>
                    {inc.followUps.length > 0 && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCollapsed(inc.id);
                        }}
                        className="text-[12px] text-ink-secondary hover:text-ink"
                      >
                        {collapsedIds.has(inc.id)
                          ? t("incidentsPage.showFollowUps", { count: String(inc.followUps.length) })
                          : t("incidentsPage.hideFollowUps")}
                      </button>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        router.push(`/events/${eventId}/health/participants/${participantId}/incident?followUp=${inc.id}`);
                      }}
                      className="text-[13px] text-ember hover:underline"
                    >
                      {t("incidentsPage.followUpButton")}
                    </button>
                  </div>
                </div>

                {inc.followUps.length > 0 && !collapsedIds.has(inc.id) && (
                  <div className="ml-4 mt-2 flex flex-col gap-1.5 border-l border-mist pl-3">
                    {inc.followUps.map((fu) => (
                      <div
                        key={fu.id}
                        onClick={() => setDetailIncident(fu)}
                        className="cursor-pointer rounded-lg p-1 hover:bg-paper-2"
                      >
                        <div className="text-[13px] text-ink-secondary">
                          {fu.photoGcsPath && (
                            <span className="mr-1" title={t("incidentForm.photoLabel")}>
                              📷
                            </span>
                          )}
                          {fu.actionSummary}
                        </div>
                        <div className="text-[12px] text-ink-secondary">{incidentMeta(fu)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </>}
      {detailIncident && (
        <IncidentDetailModal
          eventId={eventId}
          participantId={participantId}
          incident={detailIncident}
          onClose={() => setDetailIncident(null)}
          onChanged={() => {
            loadIncidents();
            setDetailIncident(null);
          }}
        />
      )}
    </>
  );
}
