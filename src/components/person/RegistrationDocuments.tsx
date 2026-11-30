"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { UploadReviewActions } from "@/components/participants/UploadReview";

// A registration's documents (moved unchanged from the participant detail, 2026-11-30, so the one person page and
// the old pages share it): received / missing toggle, upload, "Vytvořit" from the template, the person's permanent
// documents, sent documents, portal uploads waiting for review.
export type DocStatus = {
  docTypeId: string;
  name: string;
  received: boolean;
  receivedAt: string | null;
  receivedVia: string | null;
  driveUrl: string | null;
  // The newest received file (slice 6 #3), opened via /api/events/<id>/documents/<fileId>.
  fileId: string | null;
  // Received through the person's permanent document (slice 6 #4); `event` = where it came from.
  fromProfile: { event: string | null; url: string | null } | null;
  fromDetails?: boolean;
  canGenerate?: boolean;
  // Created and sent by the app (acceptance, Vytvořit, portal download) -- not received.
  sent?: { fileId: string | null; at: string; driveUrl: string | null } | null;
  // Portal uploads waiting for review / rejected (slice 4 #6-7).
  review: { id: string; filename: string | null; receivedAt: string; status: "pending" | "rejected"; note: string | null }[];
};

export default function RegistrationDocuments({ eventId, participantId, onError }: { eventId: string; participantId: string; onError?: (m: string) => void }) {
  const { t } = useTranslations();
  const [docs, setDocs] = useState<DocStatus[]>([]);
  const [togglingDoc, setTogglingDoc] = useState<string | null>(null);
  const setError = (m: string | null) => m && onError?.(m);
  const loadDocs = () =>
    fetch(`/api/participants/${participantId}/documents?byType=1`)
      .then((r) => (r.ok ? r.json() : []))
      .then(setDocs)
      .catch(() => {});
  useEffect(() => {
    loadDocs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [participantId]);
  async function generateDoc(d: DocStatus) {
    setTogglingDoc(d.docTypeId);
    const win = window.open("", "_blank");
    const res = await fetch(`/api/events/${eventId}/participants/${participantId}/documents/${d.docTypeId}/generate`, { method: "POST" }).catch(() => null);
    setTogglingDoc(null);
    if (!res?.ok) {
      win?.close();
      setError(t("participantDetail.generateDocFailed"));
      return;
    }
    const url = URL.createObjectURL(await res.blob());
    if (win) win.location.href = url;
    else window.open(url, "_blank");
  }
  async function uploadDoc(d: DocStatus, file: File | undefined) {
    if (!file) return;
    setTogglingDoc(d.docTypeId);
    const form = new FormData();
    form.set("file", file);
    const res = await fetch(`/api/events/${eventId}/participants/${participantId}/documents/${d.docTypeId}/upload`, { method: "POST", body: form }).catch(() => null);
    setTogglingDoc(null);
    if (!res?.ok) setError(t(res?.status === 400 ? "portal.uploadBadFile" : "portal.uploadFailed"));
    loadDocs();
  }
  async function toggleDoc(d: DocStatus) {
    setTogglingDoc(d.docTypeId);
    await fetch(`/api/events/${eventId}/participants/${participantId}/documents/${d.docTypeId}`, { method: d.received ? "DELETE" : "POST" });
    setTogglingDoc(null);
    loadDocs();
  }
  if (!docs.length) return <p className="text-[13px] text-ink-secondary">{t("participantDetail.documentsEmpty")}</p>;
  return (
    <ul className="flex flex-col gap-1.5">
      {docs.map((d) => (
        <li key={d.docTypeId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-mist px-3 py-2 text-[14px]">
          <span className="text-ink">{d.name}</span>
          <span className="flex items-center gap-2 text-[12px] text-ink-secondary">
            {d.fromProfile &&
              (d.fromProfile.url ? (
                <a href={d.fromProfile.url} target="_blank" rel="noreferrer" className="text-pine hover:underline" title={t("personDocs.fromProfileHint")}>
                  {d.fromProfile.event ? t("personDocs.fromProfileEvent", { event: d.fromProfile.event }) : t("personDocs.fromProfile")}
                </a>
              ) : (
                // An earlier event's tick (no file): received, nothing to open.
                <span className="text-pine" title={t("personDocs.fromProfileNoFileHint")}>
                  {d.fromProfile.event ? t("personDocs.fromProfileEvent", { event: d.fromProfile.event }) : t("personDocs.fromProfile")}
                </span>
              ))}
            {d.fromDetails && !d.receivedVia && <span className="text-pine" title={t("detailsDocs.hint")}>{t("detailsDocs.done")}</span>}
            {d.received && d.receivedAt && !(d.fromProfile && !d.receivedVia) && (
              <span>
                {new Date(d.receivedAt).toLocaleDateString("cs-CZ")}
                {d.receivedVia && ` · ${t(`participantDetail.documentsVia.${d.receivedVia}`)}`}
              </span>
            )}
            {d.fileId && (
              <a href={`/api/events/${eventId}/documents/${d.fileId}?inline=1`} target="_blank" rel="noreferrer" className="text-ember hover:underline">
                {t("uploadReview.open")}
              </a>
            )}
            {d.sent && (
              <span className="text-ink-secondary">
                {t("participantDetail.docSent", { date: new Date(d.sent.at).toLocaleDateString("cs-CZ") })}{" "}
                {d.sent.fileId && (
                  <a href={`/api/events/${eventId}/documents/${d.sent.fileId}?inline=1`} target="_blank" rel="noreferrer" className="text-ember hover:underline">
                    {t("uploadReview.open")}
                  </a>
                )}
                {d.sent.driveUrl && (
                  <a href={d.sent.driveUrl} target="_blank" rel="noreferrer" className="ml-1 text-ember hover:underline">
                    Drive ↗
                  </a>
                )}
              </span>
            )}
            {d.driveUrl && (
              <a href={d.driveUrl} target="_blank" rel="noreferrer" className="text-ember hover:underline">
                Drive ↗
              </a>
            )}
            {d.canGenerate && (
              <button type="button" onClick={() => generateDoc(d)} disabled={togglingDoc === d.docTypeId} title={t("participantDetail.generateDocHint")} className="text-ember hover:underline disabled:opacity-50">
                {togglingDoc === d.docTypeId ? t("common.loading") : t("participantDetail.generateDoc")}
              </button>
            )}
            <label className={"cursor-pointer text-ember hover:underline " + (togglingDoc === d.docTypeId ? "pointer-events-none opacity-50" : "")}>
              {t("personDocs.upload")}
              <input
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                onChange={(e) => {
                  uploadDoc(d, e.target.files?.[0]);
                  e.target.value = "";
                }}
                className="sr-only"
              />
            </label>
            {/* Only from the profile: nothing here to untick (revoke it on the person page). */}
            {d.fromProfile && !d.receivedVia ? (
              <span className="rounded-full bg-pine/15 px-2 py-0.5 text-pine">{t("participantsPage.docReceived")}</span>
            ) : (
              <button
                type="button"
                onClick={() => toggleDoc(d)}
                disabled={togglingDoc === d.docTypeId}
                title={t("participantsPage.toggleDocumentHint")}
                className={
                  "rounded-full px-2 py-0.5 disabled:opacity-50 " +
                  (d.received ? "bg-pine/15 text-pine hover:bg-pine/25" : "bg-mist text-ink-secondary hover:bg-paper")
                }
              >
                {d.received ? t("participantsPage.docReceived") : t("participantsPage.docMissing")}
              </button>
            )}
          </span>
          {d.review?.map((u) => (
            <div key={u.id} className="flex basis-full flex-col gap-1 border-t border-mist/60 pt-1.5 text-[12.5px]">
              <span className={u.status === "pending" ? "text-amber-700" : "text-red-700"}>
                {t(u.status === "pending" ? "uploadReview.pendingFrom" : "uploadReview.rejectedNote", { date: new Date(u.receivedAt).toLocaleDateString("cs-CZ"), note: u.note ?? "" })}
                {u.filename && <span className="text-ink-secondary"> · {u.filename}</span>}
              </span>
              {u.status === "pending" && <UploadReviewActions eventId={eventId} docId={u.id} onDone={loadDocs} />}
            </div>
          ))}
        </li>
      ))}
    </ul>
  );
}
