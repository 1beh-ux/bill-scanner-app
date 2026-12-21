"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { parseFolderId } from "@/lib/drive-errors";
import { runDriveExport, type ExportSummary } from "@/lib/drive-export-client";
import { driveErrorText, type DriveErrorInfo } from "@/lib/drive-error-messages";

type Identity = {
  kind: "user" | "service_account";
  email: string;
  serviceAccountEmail: string;
  connectedAt: string | null;
  configuredBy: { id: string; displayName: string } | null;
  warning: "no_connection" | "token_invalid" | "user_inactive" | null;
};
type IdentityResponse = {
  identity: Identity;
  me: { connected: boolean; email: string | null; connectedAt: string | null; tokenInvalid: boolean };
  isConfiguredByMe: boolean;
  sameFolder: boolean;
};
type Label = "ingest" | "export" | "participants" | "processed" | "manifest" | "health" | "participantsList" | "planning" | "tickets";
type FolderResult =
  | { ok: true; folderId: string; name: string }
  | { ok: false; folderId: string | null; error: string; params: DriveErrorInfo };
type FolderField =
  | "driveIngestFolderId" | "driveExportFolderId" | "driveParticipantsFolderId" | "driveProcessedFolderId"
  | "driveManifestFolderId" | "driveHealthFolderId" | "driveParticipantsListFolderId" | "drivePlanningFolderId" | "driveTicketsFolderId";
type EventDrive = {
  driveIngestFolderId: string | null;
  driveExportFolderId: string | null;
  driveParticipantsFolderId: string | null;
} & Partial<Record<FolderField, string | null>>;

const inputClass =
  "w-full rounded-lg border border-mist bg-paper-2 px-3 py-2 text-[14px] text-ink focus:outline-none focus:ring-1 focus:ring-ember";
const btnPrimary =
  "rounded-lg bg-ember px-4 py-2 text-[14px] font-medium text-white hover:bg-ember-hover disabled:opacity-50";
const btnSecondary =
  "rounded-lg border border-mist bg-paper px-3 py-1.5 text-[13px] text-ink hover:bg-paper-2 disabled:opacity-50";

// group: import (bills come in) / export (each export in its own folder; empty = the bill export folder).
const FIELDS: { label: Label; field: FolderField; body: string; labelKey: string; group: "import" | "export"; fallback?: boolean }[] = [
  { label: "ingest", field: "driveIngestFolderId", body: "ingestFolderId", labelKey: "driveSettings.ingestFolderLabel", group: "import" },
  // Imported files are moved here after a Drive import (and the cleanup tool's default target).
  { label: "processed", field: "driveProcessedFolderId", body: "processedFolderId", labelKey: "driveSettings.processedFolderLabel", group: "import" },
  { label: "export", field: "driveExportFolderId", body: "exportFolderId", labelKey: "driveSettings.exportFolderLabel", group: "export" },
  { label: "manifest", field: "driveManifestFolderId", body: "manifestFolderId", labelKey: "driveSettings.manifestFolderLabel", group: "export", fallback: true },
  { label: "health", field: "driveHealthFolderId", body: "healthFolderId", labelKey: "driveSettings.healthFolderLabel", group: "export", fallback: true },
  { label: "participantsList", field: "driveParticipantsListFolderId", body: "participantsListFolderId", labelKey: "driveSettings.participantsListFolderLabel", group: "export", fallback: true },
  { label: "participants", field: "driveParticipantsFolderId", body: "participantsFolderId", labelKey: "driveSettings.participantsFolderLabel", group: "export", fallback: true },
  { label: "planning", field: "drivePlanningFolderId", body: "planningFolderId", labelKey: "driveSettings.planningFolderLabel", group: "export", fallback: true },
  { label: "tickets", field: "driveTicketsFolderId", body: "ticketsFolderId", labelKey: "driveSettings.ticketsFolderLabel", group: "export", fallback: true },
];
const valuesOf = (ev: Partial<Record<FolderField, string | null>>) => Object.fromEntries(FIELDS.map((f) => [f.label, ev[f.field] ?? ""])) as Record<Label, string>;

// The event's Drive settings: whose Google account does the work, the three
// folders (ids or pasted URLs), an explicit per-folder connection test, and the
// bills export. Every failure is shown as a precise, translated message that
// names the account and folder involved.
export default function DriveSettingsTab({
  eventId,
  event,
  driveConnect,
  onSaved,
  readOnly = false,
  part,
}: {
  eventId: string;
  event: EventDrive & { driveExportFolderId: string | null; manifestCategoryMode?: string | null };
  driveConnect: string | null;
  onSaved: () => void;
  // Not an organization admin: sees what is connected, can test and export, changes nothing (audit 2026-11-05).
  readOnly?: boolean;
  // 2026-12-21, Propojení sub-menu: the connected account · the folders · the bills export to the manifest.
  part: "account" | "folders" | "manifest";
}) {
  const { t } = useTranslations();
  const [info, setInfo] = useState<IdentityResponse | null>(null);
  const [values, setValues] = useState<Record<Label, string>>(valuesOf(event));
  const [saving, setSaving] = useState(false);
  // Manifest category layout: pairs (Kategorie n + Částka n) or one column per category.
  const [categoryMode, setCategoryMode] = useState(event.manifestCategoryMode === "columns" ? "columns" : "pairs");
  async function saveCategoryMode(mode: string) {
    setCategoryMode(mode);
    await fetch(`/api/events/${eventId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ manifestCategoryMode: mode }) });
    onSaved();
  }
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<{ code: string; field?: string } | null>(null);

  const [testing, setTesting] = useState(false);
  const [testResults, setTestResults] = useState<Partial<Record<Label, FolderResult>> | null>(null);

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<{ code: string; info: DriveErrorInfo } | null>(null);
  const [exportResult, setExportResult] = useState<ExportSummary | null>(null);

  const loadIdentity = useCallback(async () => {
    const res = await fetch(`/api/events/${eventId}/drive-identity`);
    if (res.ok) setInfo(await res.json());
  }, [eventId]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/events/${eventId}/drive-identity`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => !cancelled && d && setInfo(d))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [eventId]);

  const parsed = Object.fromEntries(FIELDS.map((f) => [f.label, parseFolderId(values[f.label])])) as Record<Label, string | null>;
  const sameFolder = !!parsed.ingest && parsed.ingest === parsed.export;
  const anyFolder = FIELDS.some((f) => values[f.label].trim());

  function setValue(label: Label, v: string) {
    setValues((prev) => ({ ...prev, [label]: v }));
    setSaved(false);
    setTestResults(null);
  }

  async function runTest(body?: Record<string, string>) {
    setTesting(true);
    const res = await fetch(`/api/events/${eventId}/drive-test`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    setTesting(false);
    if (res.ok) setTestResults((await res.json()).results);
  }

  async function save(e: React.FormEvent) {
    if (readOnly) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    const res = await fetch(`/api/events/${eventId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(FIELDS.map((f) => [f.field, values[f.label].trim() || null]))),
    });
    setSaving(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setSaveError({ code: data.error ?? "save_failed", field: data.field });
      return;
    }
    // Show the ids as saved (a pasted URL becomes its id) and check the connection right away.
    const ev = await res.json();
    setValues(valuesOf(ev));
    setSaved(true);
    onSaved();
    loadIdentity();
    runTest();
  }

  async function takeOver() {
    await fetch(`/api/events/${eventId}/drive-take-over`, { method: "POST" });
    loadIdentity();
  }

  async function doExport(recreateManifest = false) {
    setExporting(true);
    setExportError(null);
    setExportResult(null);
    const out = await runDriveExport(eventId, recreateManifest, () => {});
    setExporting(false);
    if (!out.ok) {
      setExportError({ code: out.data.error ?? "drive_unknown", info: out.data });
      return;
    }
    setExportResult(out.data);
  }

  const identity = info?.identity;
  const fieldError = (label: Label) => (saveError?.code === "not_a_folder_id" && saveError.field === FIELDS.find((f) => f.label === label)?.field);

  return (
    <>
      {part === "account" && (<>
      <h2 className="mb-3 text-[16px] font-semibold text-ink">{t("driveSettings.title")}</h2>

      {/* --- whose Google account does this event's Drive work? --- */}
      <div className="mb-6 rounded-lg border border-mist bg-paper-2 p-3">
        <p className="mb-1 text-[14px] font-medium text-ink">{t("driveSettings.identityTitle")}</p>
        {!identity ? (
          <p className="text-[13px] text-ink-secondary">{t("common.loading")}</p>
        ) : identity.kind === "user" ? (
          <p className="mb-2 text-[13px] text-ink">
            {t("driveSettings.identityUser", {
              email: identity.email,
              name: identity.configuredBy?.displayName ?? "",
              date: identity.connectedAt ? new Date(identity.connectedAt).toLocaleDateString("cs-CZ") : "",
            })}
          </p>
        ) : (
          <div className="mb-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-[13px] text-amber-900">
            <p className="font-medium">{t("driveSettings.identityFallback", { email: identity.email || "—" })}</p>
            {identity.warning && (
              <p>
                {t(`driveSettings.warning.${identity.warning}`, { name: identity.configuredBy?.displayName ?? "" })}
              </p>
            )}
          </div>
        )}

        {driveConnect === "connected" && <p className="mb-2 text-[13px] text-pine">{t("driveSettings.connectDone")}</p>}
        {driveConnect === "error" && <p className="mb-2 text-[13px] text-red-600">{t("driveSettings.connectError")}</p>}
        {driveConnect === "in_use" && <p className="mb-2 text-[13px] text-red-600">{t("driveSettings.connectInUse")}</p>}

        {info && (
          <p className="mb-2 text-[12px] text-ink-secondary">
            {info.me.connected
              ? t(info.me.tokenInvalid ? "driveSettings.meExpired" : "driveSettings.meConnected", { email: info.me.email ?? "" })
              : t("driveSettings.meNotConnected")}
          </p>
        )}

        {readOnly && <p className="mb-2 rounded-lg bg-paper-2 px-3 py-2 text-[13px] text-ink-secondary">{t("eventSettings.adminManaged")}</p>}
        {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <a href={`/api/mail-oauth/authorize?eventId=${eventId}&purpose=drive`} className={btnSecondary}>
            {info?.me.connected ? t("driveSettings.reconnect") : t("driveSettings.connectMine")}
          </a>
          {info && !info.isConfiguredByMe && (
            <button type="button" onClick={takeOver} className={btnSecondary}>
              {t("driveSettings.takeOver")}
            </button>
          )}
        </div>
        )}
      </div>

      {/* --- what access is needed (replaces the old "share with the service account" text) --- */}
      <p className="mb-1 text-[13px] text-ink-secondary">
        {t("driveSettings.accessNeeded", { email: identity?.email || "…" })}
      </p>
      {identity?.kind === "service_account" && (
        <p className="mb-2 text-[13px] text-ink-secondary">
          {t("driveSettings.accessNeededSa", { email: identity.serviceAccountEmail })}
        </p>
      )}
      <p className="mb-4 text-[12px] text-ink-secondary">{t("driveSettings.accessRoles")}</p>
      </>)}

      {/* --- folders --- */}
      {part === "folders" && (<>
      <h2 className="mb-3 text-[16px] font-semibold text-ink">{t("driveSettings.foldersTitle")}</h2>
      <form onSubmit={save} className="mb-1 flex max-w-xl flex-col gap-3">
        {FIELDS.map((f, i) => (
          <div key={f.label}>
            {FIELDS[i - 1]?.group !== f.group && (
              <h3 className="mb-1 mt-2 text-[14px] font-semibold text-ink">
                {t(f.group === "import" ? "driveSettings.groupImport" : "driveSettings.groupExport")}
                {f.group === "export" && <span className="ml-2 text-[12px] font-normal text-ink-secondary">{t("driveSettings.groupExportHint")}</span>}
              </h3>
            )}
            <label className="text-[13px] text-ink-secondary">
              {t(f.labelKey)}
              <input
                type="text"
                readOnly={readOnly}
                value={values[f.label]}
                onChange={(e) => setValue(f.label, e.target.value)}
                placeholder={f.fallback ? t("driveSettings.folderFallbackPlaceholder") : t("driveSettings.folderPlaceholder")}
                className={inputClass + " mt-1"}
              />
            </label>
            {values[f.label].trim() &&
              (parsed[f.label] ? (
                parsed[f.label] !== values[f.label].trim() && (
                  <p className="mt-0.5 text-[12px] text-ink-secondary">
                    {t("driveSettings.resolvedId")} <code>{parsed[f.label]}</code>
                  </p>
                )
              ) : (
                <p className="mt-0.5 text-[12px] text-red-600">{driveErrorText(t, "not_a_folder_id", { folderLabel: f.label })}</p>
              ))}
            {fieldError(f.label) && (
              <p className="mt-0.5 text-[12px] text-red-600">{driveErrorText(t, "not_a_folder_id", { folderLabel: f.label })}</p>
            )}
            {parsed[f.label] && (
              <a href={`https://drive.google.com/drive/folders/${parsed[f.label]}`} target="_blank" rel="noreferrer" className="mt-0.5 inline-block text-[12px] text-ember hover:underline">
                {t("driveSettings.openFolder")} ↗
              </a>
            )}
            {testResults?.[f.label] && <FolderStatus result={testResults[f.label]!} />}
          </div>
        ))}
        <p className="text-[12px] text-ink-secondary">{t("driveSettings.participantsFolderHint")}</p>
        <p className="text-[12px] text-ink-secondary">{t("driveSettings.folderIdHint")}</p>
        {sameFolder && <p className="text-[13px] text-amber-700">{t("driveSettings.error.same_folder")}</p>}
        {saveError && saveError.code !== "not_a_folder_id" && <p className="text-[13px] text-red-600">{t("driveSettings.errorSaveFailed")}</p>}

        <div className="flex flex-wrap items-center gap-3">
          {!readOnly && (
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? t("common.loading") : t("driveSettings.saveFolders")}
            </button>
          )}
          <button
            type="button"
            disabled={testing || !anyFolder}
            onClick={() =>
              runTest(Object.fromEntries(FIELDS.map((f) => [f.body, values[f.label]])))
            }
            className={btnSecondary}
          >
            {testing ? t("driveSettings.testing") : t("driveSettings.testConnection")}
          </button>
          {saved && <span className="text-[13px] text-pine">{t("driveSettings.saved")}</span>}
        </div>
      </form>
      {!anyFolder && <p className="mt-2 text-[12px] text-ink-secondary">{t("driveSettings.noFoldersSet")}</p>}
      </>)}

      {/* --- export of approved bills to the manifest --- */}
      {part === "manifest" && (
      <div>
        <h2 className="mb-3 text-[16px] font-semibold text-ink">{t("driveSettings.manifestTitle")}</h2>
        <label className="mb-3 block max-w-md text-[13px] text-ink-secondary">
          {t("manifestMode.label")}
          <select value={categoryMode} onChange={(e) => saveCategoryMode(e.target.value)} className="mt-1 w-full rounded-lg border border-mist bg-paper-2 px-3 py-2 text-[14px] text-ink">
            <option value="pairs">{t("manifestMode.pairs")}</option>
            <option value="columns">{t("manifestMode.columns")}</option>
          </select>
          <span className="mt-1 block text-[11.5px]">{t("manifestMode.hint")}</span>
        </label>
        <button type="button" onClick={() => doExport(false)} disabled={exporting || !event.driveExportFolderId} className={btnPrimary}>
          {exporting ? t("driveSettings.exporting") : t("driveSettings.exportButton")}
        </button>
        {!event.driveExportFolderId && <p className="mt-2 text-[12px] text-ink-secondary">{t("driveSettings.exportNoFolderSet")}</p>}

        {exportError && (
          <div className="mt-2">
            <p className="text-[14px] text-red-600">{driveErrorText(t, exportError.code, exportError.info)}</p>
            {exportError.code === "manifest_missing" && (
              <button type="button" onClick={() => doExport(true)} disabled={exporting} className={btnSecondary + " mt-2"}>
                {t("driveSettings.recreateManifest")}
              </button>
            )}
          </div>
        )}

        {exportResult && (
          <div className="mt-3 text-[14px] text-ink">
            <p>
              {t("driveSettings.exportResultSummary", {
                total: String(exportResult.totalApproved),
                new: String(exportResult.newlyExported),
                already: String(exportResult.alreadyExported),
              })}
            </p>
            {exportResult.exportFailures && exportResult.exportFailures.length > 0 && (
              <ul className="my-1 list-disc pl-5 text-[13px] text-red-600">
                {exportResult.exportFailures.map((f) => (
                  <li key={f.filename}>
                    {f.filename}: {driveErrorText(t, f.error, { identity: identity?.email, serviceAccount: identity?.serviceAccountEmail, folderLabel: "export" })}
                  </li>
                ))}
              </ul>
            )}
            <a
              href={`https://docs.google.com/spreadsheets/d/${exportResult.manifestSpreadsheetId}/edit`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-ember hover:underline"
            >
              {t("driveSettings.exportOpenManifest")}
            </a>
          </div>
        )}
      </div>
      )}
    </>
  );
}

function FolderStatus({ result }: { result: FolderResult }) {
  const { t } = useTranslations();
  return result.ok ? (
    <p className="mt-0.5 text-[12px] text-pine">✓ {t("driveSettings.testResultAccessible", { name: result.name })}</p>
  ) : (
    <p className="mt-0.5 text-[12px] text-red-600">✗ {driveErrorText(t, result.error, result.params)}</p>
  );
}
