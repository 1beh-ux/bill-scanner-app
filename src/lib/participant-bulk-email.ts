import { prisma } from "@/lib/prisma";
import { profileDocuments } from "@/lib/person-documents";
import { detailsDocuments } from "@/lib/details-documents";
import { countsAsReceived } from "@/lib/registration-status";
import { resolveEmailTemplate, senderIdentity, substituteVariables } from "@/lib/email-template";
import { REGISTRATION_ACCEPTANCE_PAGE_PURPOSE_KEY, REGISTRATION_ACCEPTANCE_PURPOSE_KEY } from "@/lib/email-template-purpose-keys";
import { sendEmailWithOptionalAttachment } from "@/lib/mail";
import { templateFiles } from "@/lib/email-files";
import { eventTemplateKey } from "@/lib/email-kinds";
import { resolveVariables, resolveContactEmail, ensureRegistrationNumber, effectivePriceCzk, buildVariableSymbol, usesPortalLink, resolvePaymentQrImage } from "@/lib/document-variables";
import { inlineMark, type InlineImage } from "@/lib/mail-mime";
import { ADULT_CONDITION, docConditionKey } from "@/lib/email-conditions";
import { ccAddresses, readCcRule, readEmailCc } from "@/lib/email-cc";
import { withMembers } from "@/lib/children";
import { exportGoogleDocPdf, mergeAndExportDocument } from "@/lib/document-merge";
import { saveGeneratedParticipantDocument } from "@/lib/participant-document-store";
import { participantsRootFolderId, syncParticipantDocumentToDrive, documentFileBaseName } from "@/lib/mail-drive-sync";
import { getOrCreateSubfolder } from "@/lib/drive";
import { blankDisabled, documentDisplayName, type DocumentTypeData } from "@/lib/mail-reply-template";

export interface BulkEmailResult {
  participantId: string;
  guardianId: string;
  guardianEmail: string;
  status: "sent" | "failed";
  errorMessage?: string;
}

export interface BulkSendOutcome {
  results: BulkEmailResult[];
  documentsGenerated: number;
  // Distinct names of documents that couldn't be generated (an email, if
  // sent, still went out without them) -- surfaced so that isn't silent.
  documentFailures: string[];
}

/**
 * Generates the acceptance-send's auto-attach documents for one
 * participant: assigns a stable registration number (payment variable
 * symbol) the first time this runs for them, resolves merge variables, and
 * merges every event document type flagged autoAttachOnAccept (further
 * filtered by whichever ones the admin left checked in the send dialog --
 * `allowedDocumentTypeIds`, undefined meaning "all"). A single template
 * failing to merge is logged and skipped rather than blocking the send.
 */
async function buildAutoAttachDocuments(
  participant: Awaited<ReturnType<typeof loadParticipant>>,
  event: {
    id: string;
    name: string;
    startDate: Date;
    memberPriceCzk: number | null;
    nonMemberPriceCzk: number | null;
    registrationBankAccountNumber: string | null;
    registrationBankCode: string | null;
    vsYear?: number | null;
    vsEventType: number | null;
    vsOrderInYear: number | null;
    vsMembershipFieldKey: string | null;
    mailQuestionnaireUrl: string | null;
    qrSizeMm: number | null;
    registrationDeadline: Date | null;
    driveParticipantsFolderId: string | null;
    driveExportFolderId: string | null;
  },
  allowedDocumentTypeIds: string[] | undefined,
  generatedByUserId: string | null,
  // Fixed attachments exported once per send, shared by every participant.
  staticPdfs: Map<string, Promise<Buffer>>
): Promise<{
  attachments: { buffer: Buffer; filename: string; mimeType: string }[];
  failedDocuments: string[];
  generatedCount: number;
  // Part 11-I: {{attachments_list}} in the acceptance e-mail is built from what
  // actually got attached, not a static list -- collected here since this is
  // where that's decided.
  attachedDocumentNames: string[];
}> {
  let generatedCount = 0;
  const failedDocuments: string[] = [];
  const attachedDocumentNames: string[] = [];
  if (!participant) return { attachments: [], failedDocuments, generatedCount, attachedDocumentNames };

  await ensureRegistrationNumber(participant.id, event.id);
  const refreshed = await prisma.participant.findUnique({ where: { id: participant.id } });
  if (!refreshed) return { attachments: [], failedDocuments, generatedCount, attachedDocumentNames };

  const documentTypes = await prisma.eventListItem.findMany({
    where: { eventId: event.id, kind: "document", active: true },
  });

  const attachments: { buffer: Buffer; filename: string; mimeType: string }[] = [];
  const { text, images, imageSizesMm } = await resolveVariables(
    {
      ...refreshed,
      customFieldValues: refreshed.customFieldValues as Record<string, string> | null,
      guardians: participant.guardians,
    },
    event,
    "documents",
    // Documents are generated on a real send: a {{portal_link}} in them gets a real link.
    true
  );

  // The participant's Drive folder, when one is configured: the merged Google
  // Doc is kept there next to the PDF so it can be edited and re-created.
  const rootFolderId = participantsRootFolderId(event);
  let participantFolderId: string | null = null;
  if (rootFolderId) {
    participantFolderId = await getOrCreateSubfolder(event.id, rootFolderId, participant.name, "participants").catch((err) => {
      console.log(`[participant-bulk-email] couldn't open Drive folder for participant ${participant.id}:`, String(err));
      return null;
    });
  }

  // "Jen když ho ještě nemá": what this person already has (received here, from the profile, by the details).
  const has = documentTypes.some((d) => (d.data as DocumentTypeData | null)?.attachOnlyIfMissing) ? await alreadyHas(participant) : new Set<string>();

  for (const docType of documentTypes) {
    const data = docType.data as DocumentTypeData | null;
    if (!data?.templateGoogleDocId) continue;
    if (!willGenerate(docType.id, data, allowedDocumentTypeIds)) continue;
    if (data.attachOnlyIfMissing && has.has(docType.id)) continue;

    if (data?.staticAttachment) {
      try {
        if (!staticPdfs.has(docType.id)) staticPdfs.set(docType.id, exportGoogleDocPdf(event.id, data.templateGoogleDocId!));
        attachments.push({ buffer: await staticPdfs.get(docType.id)!, filename: `${docType.name}.pdf`, mimeType: "application/pdf" });
        attachedDocumentNames.push(documentDisplayName({ ...docType, data }));
      } catch (err) {
        staticPdfs.delete(docType.id);
        failedDocuments.push(docType.name);
        console.log(`[participant-bulk-email] failed to export fixed attachment "${docType.name}":`, String(err));
      }
      continue;
    }

    try {
      const buffer = await mergeAndExportDocument(
        event.id,
        data.templateGoogleDocId,
        blankDisabled(text, data),
        images,
        participantFolderId ? { folderId: participantFolderId, name: documentFileBaseName(participant.name, docType) } : undefined,
        imageSizesMm
      );
      const filename = `${docType.name}.pdf`;
      attachments.push({ buffer, filename, mimeType: "application/pdf" });
      attachedDocumentNames.push(documentDisplayName({ ...docType, data }));
      generatedCount++;
      // Persisted the same way a received document is (see
      // participant-document-store.ts's own comment) -- a save failure
      // here shouldn't block the email, which already has the attachment
      // in hand, so it's logged and skipped rather than thrown.
      try {
        const saved = await saveGeneratedParticipantDocument({
          eventId: event.id,
          participantId: participant.id,
          eventListItemId: docType.id,
          buffer,
          filename,
          generatedByUserId,
        });
        // Straight into the participant's Drive folder when one is
        // configured (replacing the previous PDF in place on a regenerate);
        // if Drive fails the row stays pending for the sync button.
        if (rootFolderId) {
          await syncParticipantDocumentToDrive(saved.id, rootFolderId, { replaceFileId: saved.previousDriveFileId }).catch((err) =>
            console.log(`[participant-bulk-email] Drive upload of "${docType.name}" for participant ${participant.id} failed (sync button will retry):`, String(err))
          );
        }
      } catch (err) {
        console.log(`[participant-bulk-email] failed to save generated document "${docType.name}" for participant ${participant.id}:`, String(err));
      }
    } catch (err) {
      failedDocuments.push(docType.name);
      console.log(`[participant-bulk-email] failed to merge document "${docType.name}" for participant ${participant.id}:`, String(err));
    }
  }

  return { attachments, failedDocuments, generatedCount, attachedDocumentNames };
}

/**
 * The documents a participant e-mail carries (2026-10-22): the given document types -- fixed ones as
 * they are (exported once per send via `staticPdfs`), templates generated for this participant -- for
 * the status e-mail and the health summary (Nastavení akce -> Pošta, src/lib/email-attachments.ts).
 */
export async function documentAttachmentsFor(
  participantId: string,
  event: Parameters<typeof buildAutoAttachDocuments>[1],
  documentTypeIds: string[],
  generatedByUserId: string | null,
  staticPdfs: Map<string, Promise<Buffer>>
) {
  if (!documentTypeIds.length) return { attachments: [], failedDocuments: [] as string[], generatedCount: 0, attachedDocumentNames: [] as string[] };
  return buildAutoAttachDocuments(await loadParticipant(participantId), event, documentTypeIds, generatedByUserId, staticPdfs);
}

/** Document types this participant already has: received here, covered by a permanent document or the details. */
export async function alreadyHas(p: { id: string; eventId: string; childId: string | null }): Promise<Set<string>> {
  const [docs, profile, details] = await Promise.all([
    prisma.participantDocument.findMany({ where: { participantId: p.id }, select: { eventListItemId: true, receivedVia: true, reviewStatus: true } }),
    profileDocuments([p]),
    detailsDocuments([p.id]),
  ]);
  return new Set([
    ...docs.filter(countsAsReceived).map((d) => d.eventListItemId),
    ...(profile.get(p.id) ?? []).map((d) => d.eventListItemId),
    ...(details.get(p.id) ?? []).map((d) => d.eventListItemId),
  ]);
}

// The send dialog's ticked documents decide; autoAttachOnAccept is only the
// default when no explicit choice is sent. (Previously both had to hold, so
// ticking a document not flagged autoAttachOnAccept silently did nothing.)
function willGenerate(docTypeId: string, data: DocumentTypeData | null, allowed: string[] | undefined): boolean {
  if (!data?.templateGoogleDocId) return false;
  return allowed ? allowed.includes(docTypeId) : !!data.autoAttachOnAccept;
}

type EventRow = NonNullable<Awaited<ReturnType<typeof prisma.event.findUnique>>>;
type ParticipantRow = NonNullable<Awaited<ReturnType<typeof loadParticipant>>>;

/** {{variables}} of a participant e-mail -- shared by the send and the preview so they can't differ. */
async function participantEmailVars(
  participant: ParticipantRow,
  event: EventRow,
  sender: { name: string; signature: string },
  attachedDocumentNames: string[],
  createPortalLink: boolean
): Promise<Record<string, string>> {
  const { text: fieldVars } = await resolveVariables(
    { ...participant, customFieldValues: participant.customFieldValues as Record<string, string> | null },
    event,
    "email",
    createPortalLink
  );
  return {
    ...fieldVars,
    participant_name: participant.name,
    camp_name: event.name,
    sender_name: sender.name,
    signature: sender.signature,
    contact_email: resolveContactEmail(participant),
    attachments_list: attachedDocumentNames.join(", "),
    sender_email: event.senderEmail ?? "",
    // Conditions for the template's text variants (2026-11-27, email-conditions.ts): "ano" or "" (= not).
    ...(await conditionVars(participant, fieldVars.is_adult === "Ano")),
  };
}

/** has_doc_<document type> = the person already has that document (received / permanent / by details); je_dospely. */
async function conditionVars(p: { id: string; eventId: string; childId: string | null }, adult: boolean): Promise<Record<string, string>> {
  const [types, has] = await Promise.all([prisma.eventListItem.findMany({ where: { eventId: p.eventId, kind: "document" }, select: { id: true } }), alreadyHas(p)]);
  return { ...Object.fromEntries(types.map((t) => [docConditionKey(t.id), has.has(t.id) ? "ano" : ""])), [ADULT_CONDITION]: adult ? "ano" : "" };
}

/**
 * What sendBulkParticipantEmail would send to one participant, without
 * sending or generating anything: same variables; documents listed by the
 * ones that would be generated; a registration number not assigned yet shows
 * the one the send would assign (max + 1).
 */
export async function previewParticipantEmail(opts: {
  eventId: string;
  participantId: string;
  subject: string;
  body: string;
  sentByUserId: string;
  markAccepted: boolean;
  autoAttachDocumentTypeIds?: string[];
}): Promise<{ subject: string; body: string; recipients: string[] } | null> {
  const [event, participant, sentByUser] = await Promise.all([
    prisma.event.findUnique({ where: { id: opts.eventId } }),
    loadParticipant(opts.participantId),
    prisma.user.findUnique({ where: { id: opts.sentByUserId } }),
  ]);
  if (!event || !participant || participant.eventId !== opts.eventId) return null;

  let docNames: string[] = [];
  let forVars = participant;
  if (opts.markAccepted || opts.autoAttachDocumentTypeIds?.length) {
    const documentTypes = await prisma.eventListItem.findMany({ where: { eventId: event.id, kind: "document", active: true } });
    docNames = documentTypes
      .filter((d) => willGenerate(d.id, d.data as DocumentTypeData | null, opts.autoAttachDocumentTypeIds))
      .map((d) => documentDisplayName({ ...d, data: d.data as DocumentTypeData | null }));
    if (participant.registrationNumber == null) {
      const max = await prisma.participant.aggregate({ where: { eventId: event.id }, _max: { registrationNumber: true } });
      forVars = { ...participant, registrationNumber: (max._max.registrationNumber ?? 0) + 1 };
    }
  }
  const vars = await participantEmailVars(forVars, event, senderIdentity(sentByUser, "Tábor"), docNames, false);
  return {
    subject: substituteVariables(opts.subject, vars),
    body: substituteVariables(opts.body, vars),
    recipients: participant.guardians.map((g) => g.email),
  };
}

function loadParticipant(participantId: string) {
  return prisma.participant.findUnique({
    where: { id: participantId },
    include: { guardians: { where: { receivesCommunications: true } } },
  });
}

/**
 * Sends the same subject/body (with {{participant_name}}/{{camp_name}}/
 * {{sender_name}} substituted per participant) to every receiving guardian
 * of the given participants, with an optional shared manual attachment plus
 * (on acceptance sends) auto-generated registration documents. Backs both
 * the registration-acceptance send and the freeform "open email" feature --
 * same mechanics, only the subject/body/purposeKey/markAccepted differ.
 *
 * Structured like sendBulkStatusUpdates (src/lib/mail-bulk-status-send.ts):
 * per-guardian try/catch, one ParentEmailLog row per attempt regardless of
 * outcome, so one bad address never blocks the rest of the batch.
 */
export async function sendBulkParticipantEmail(opts: {
  eventId: string;
  participantIds: string[];
  subject: string;
  body: string;
  purposeKey: string;
  sentByUserId: string;
  markAccepted: boolean;
  attachment?: { buffer: Buffer; filename: string; mimeType: string };
  autoAttachDocumentTypeIds?: string[];
  // false = only (re)create the documents -- no email, no send log.
  sendEmail?: boolean;
  // Whose uploaded files go along when not the purpose key's (an own template sent as the open e-mail).
  filesKey?: string;
}): Promise<BulkSendOutcome> {
  const event = await prisma.event.findUnique({ where: { id: opts.eventId } });
  if (!event) throw new Error("event_not_found");

  const senderEmail = event.senderEmail;
  const sentByUser = await prisma.user.findUnique({ where: { id: opts.sentByUserId } });
  const sender = senderIdentity(sentByUser, "Tábor");

  const results: BulkEmailResult[] = [];
  const sendEmail = opts.sendEmail !== false;
  // For the price the acceptance e-mail carried (slice 3 C), loaded once on first use.
  let priced: Awaited<ReturnType<typeof withMembers<typeof event>>> | null = null;
  let documentsGenerated = 0;
  const failedDocs = new Set<string>();
  const staticPdfs = new Map<string, Promise<Buffer>>();
  // The e-mail's uploaded files (organization + event, src/lib/email-files.ts), downloaded once.
  const ownFiles = sendEmail ? await templateFiles(event.organizationId, event.id, opts.filesKey ?? eventTemplateKey(event, opts.purposeKey)) : [];
  // A participant not in Členové of a portal event gets "Přijetí – osobní stránka" instead (its own page,
  // {{details_link}}), loaded on first need; the admin's edited text is for the others.
  let pageTemplate: { subject: string; body: string; files: typeof ownFiles } | null = null;
  const pageFor = async (p: { childId: string | null }) => {
    if (opts.purposeKey !== REGISTRATION_ACCEPTANCE_PURPOSE_KEY || p.childId || !event.registrationConnected || !sendEmail) return null;
    if (!pageTemplate) {
      const t = await resolveEmailTemplate(event.id, REGISTRATION_ACCEPTANCE_PAGE_PURPOSE_KEY);
      pageTemplate = { subject: t.subject, body: t.body, files: await templateFiles(event.organizationId, event.id, REGISTRATION_ACCEPTANCE_PAGE_PURPOSE_KEY) };
    }
    return pageTemplate;
  };

  for (const participantId of opts.participantIds) {
    const participant = await loadParticipant(participantId);
    // Only this event's participants (ids come from the request).
    if (!participant || participant.eventId !== opts.eventId) continue;
    const page = await pageFor(participant);
    const text = page ?? opts;
    const files = page?.files ?? ownFiles;

    // Built before `vars` -- {{attachments_list}} depends on what actually got
    // attached (Part 11-I), not a static guess made before generation runs.
    // Acceptance: the ticked ones (else autoAttachOnAccept); any other e-mail: only the ticked ones.
    const generated = opts.markAccepted || opts.autoAttachDocumentTypeIds?.length
      ? await buildAutoAttachDocuments(participant, event, opts.autoAttachDocumentTypeIds, opts.sentByUserId, staticPdfs)
      : { attachments: [], failedDocuments: [] as string[], generatedCount: 0, attachedDocumentNames: [] as string[] };
    const attachments = [...(opts.attachment ? [opts.attachment] : []), ...generated.attachments, ...files];
    documentsGenerated += generated.generatedCount;
    generated.failedDocuments.forEach((d) => failedDocs.add(d));

    // Re-read: the acceptance send may just have assigned the registration number.
    const fresh = (await loadParticipant(participantId)) ?? participant;
    const vars = await participantEmailVars(fresh, event, sender, [...generated.attachedDocumentNames, ...files.map((f) => f.filename)], usesPortalLink(text.subject, text.body));
    // {{payment_qr}} / {{picture}} (2026-11-26): the payment QR right in the text, like the ticket e-mails -- this
    // person's amount and variable symbol; empty when there's nothing to pay.
    let inline: InlineImage[] = [];
    if (/\{\{\s*(payment_qr|picture)\s*\}\}/.test(text.body)) {
      priced ??= await withMembers(event);
      const qr = await resolvePaymentQrImage({ ...fresh, customFieldValues: fresh.customFieldValues as Record<string, string> | null }, priced).catch(() => null);
      vars.payment_qr = vars.picture = qr ? inlineMark("payment_qr") : "";
      if (qr) inline = [{ cid: "payment_qr", buffer: qr, mimeType: "image/png", alt: "QR platba" }];
    }
    const subject = substituteVariables(text.subject, vars);
    const body = substituteVariables(text.body, vars);

// One e-mail for all of a participant's receiving guardians (2026-12-05): all in To as equal
    // addressees, so everybody sees who else got it (CC stays for the oddíl copies). Each guardian's log row still says sent / failed (the same result).
    const toAll = [...new Set((sendEmail ? participant.guardians : []).map((g) => g.email.trim().toLowerCase()))];
    let groupSend: Promise<void> | null = null;
    for (const guardian of sendEmail ? participant.guardians : []) {
      if (!senderEmail) {
        await prisma.parentEmailLog.create({
          data: {
            participantId,
            guardianId: guardian.id,
            purposeKey: opts.purposeKey,
            status: "failed",
            errorMessage: "sender_not_configured",
            sentByUserId: opts.sentByUserId,
            subject,
          },
        });
        results.push({
          participantId,
          guardianId: guardian.id,
          guardianEmail: guardian.email,
          status: "failed",
          errorMessage: "sender_not_configured",
        });
        continue;
      }

      try {
        groupSend ??= sendEmailWithOptionalAttachment({
          to: toAll.join(", "),
          fromName: sender.name,
          senderEmail,
          subject,
          body,
          attachments,
          inline,
        });
        await groupSend;
        await prisma.parentEmailLog.create({
          data: { participantId, guardianId: guardian.id, purposeKey: opts.purposeKey, status: "sent", sentByUserId: opts.sentByUserId, subject },
        });
        results.push({ participantId, guardianId: guardian.id, guardianEmail: guardian.email, status: "sent" });
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        await prisma.parentEmailLog.create({
          data: {
            participantId,
            guardianId: guardian.id,
            purposeKey: opts.purposeKey,
            status: "failed",
            errorMessage,
            sentByUserId: opts.sentByUserId,
            subject,
          },
        });
        results.push({ participantId, guardianId: guardian.id, guardianEmail: guardian.email, status: "failed", errorMessage });
      }
    }
    // A copy for e.g. the group leader (2026-11-27, email-cc.ts): by the event's CC rule and this template's choice --
    // the same e-mail, or a short notification. Only when the e-mail went out to the participant's people.
    // The template's choice: the event's own case of it (e.g. the portal acceptance), else the key as sent.
    const ccModes = readEmailCc(event.emailCc);
    const ccMode = sendEmail && senderEmail ? (ccModes[eventTemplateKey(event, opts.purposeKey)] ?? ccModes[opts.purposeKey]) : undefined;
    if (ccMode && results.some((r) => r.participantId === participantId && r.status === "sent")) {
      const rule = readCcRule(event.ccRule);
      const person = fresh.childId ? await prisma.child.findUnique({ where: { id: fresh.childId }, select: { fieldValues: true } }) : null;
      const values = { ...((person?.fieldValues as Record<string, string> | null) ?? {}), ...((fresh.customFieldValues as Record<string, string> | null) ?? {}) };
      for (const to of ccAddresses(rule, values)) {
        const mail =
          ccMode === "copy"
            ? { subject: `Kopie: ${subject}`, body, attachments, inline }
            : { subject: substituteVariables(rule!.noticeSubject, { ...vars, original_subject: subject }), body: substituteVariables(rule!.noticeBody, { ...vars, original_subject: subject }) };
        await sendEmailWithOptionalAttachment({ to, fromName: sender.name, senderEmail: senderEmail!, ...mail }).catch((err) => console.log(`[cc] participant ${participantId}:`, String(err).slice(0, 200)));
      }
    }

    // Remember the amount this acceptance e-mail carried, so the roster can flag
    // a live price that changed afterwards (e.g. a sibling's household discount).
    if (opts.markAccepted && results.some((r) => r.participantId === participantId && r.status === "sent")) {
      priced ??= await withMembers(event);
      const merge = { ...fresh, customFieldValues: fresh.customFieldValues as Record<string, string> | null };
      // ...and its variable symbol, which the bank check also matches on (docs/bank-payments-design.md).
      await prisma.participant.update({
        where: { id: participantId },
        data: { acceptedPriceCzk: effectivePriceCzk(merge, priced), acceptedVariableSymbol: buildVariableSymbol(merge, priced) || null },
      });
    }
  }

  // Acceptance is a decision, independent of whether the email actually
  // sent (a bounced/missing address shouldn't block marking someone
  // accepted -- the admin already decided; they can retry the email
  // separately). Runs for every requested participant, guardians or not.
  if (opts.markAccepted) {
    await prisma.participant.updateMany({
      where: { id: { in: opts.participantIds } },
      data: { registrationStatus: "accepted" },
    });
    // Accepted (and maybe complete): automatic e-mails / exports (src/lib/automation.ts).
    const { runAutomation } = await import("@/lib/automation");
    await runAutomation(opts.eventId, opts.participantIds);
  }

  return { results, documentsGenerated, documentFailures: [...failedDocs] };
}
