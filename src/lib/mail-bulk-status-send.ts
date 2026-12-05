import { prisma } from "@/lib/prisma";
import { resolveEmailTemplate, senderIdentity, substituteVariables, MAIL_HELPER_BULK_STATUS_PURPOSE_KEY } from "@/lib/email-template";
import { sendEmailWithOptionalAttachment } from "@/lib/mail";
import { templateFiles } from "@/lib/email-files";
import { eventTemplateKey } from "@/lib/email-kinds";
import { attachmentIdsFor } from "@/lib/email-attachments";
import { documentAttachmentsFor } from "@/lib/participant-bulk-email";
import { getActiveDocumentTypes, getReceivedItemIds } from "@/lib/mail-helper-context";
import { buildDocumentChecklistText } from "@/lib/mail-bulk-status-template";
import { resolveVariables, resolveContactEmail, usesPortalLink } from "@/lib/document-variables";

export interface BulkStatusSendResult {
  participantId: string;
  guardianId: string;
  guardianEmail: string;
  status: "sent" | "failed";
  errorMessage?: string;
}

type EventRow = NonNullable<Awaited<ReturnType<typeof prisma.event.findUnique>>>;
type ParticipantRow = NonNullable<Awaited<ReturnType<typeof prisma.participant.findUnique>>> & {
  guardians: { email: string; receivesCommunications: boolean; name: string | null; relationship: string | null; phone: string | null }[];
};

/** {{variables}} of the bulk status e-mail -- shared by the send and the settings preview. */
async function bulkStatusVars(
  participant: ParticipantRow,
  event: EventRow,
  sender: { name: string; signature: string },
  documentTypes: Awaited<ReturnType<typeof getActiveDocumentTypes>>,
  createPortalLink: boolean
): Promise<Record<string, string>> {
  const receivedItemIds = await getReceivedItemIds(participant.id);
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
    document_checklist: buildDocumentChecklistText(documentTypes, receivedItemIds),
    questionnaire_url: event.mailQuestionnaireUrl ?? "",
    sender_name: sender.name,
    signature: sender.signature,
    contact_email: resolveContactEmail(participant),
  };
}

/** The bulk status e-mail for one real participant, from a template being edited. */
export async function previewBulkStatusEmail(
  eventId: string,
  participantId: string,
  sentByUserId: string,
  template: { subject: string; body: string }
): Promise<{ subject: string; body: string } | null> {
  const [event, participant, user] = await Promise.all([
    prisma.event.findUnique({ where: { id: eventId } }),
    prisma.participant.findUnique({ where: { id: participantId }, include: { guardians: { where: { receivesCommunications: true } } } }),
    prisma.user.findUnique({ where: { id: sentByUserId } }),
  ]);
  if (!event || !participant || participant.eventId !== eventId) return null;
  const vars = await bulkStatusVars(participant, event, senderIdentity(user, "Pošta tábora"), await getActiveDocumentTypes(eventId), false);
  return { subject: substituteVariables(template.subject, vars), body: substituteVariables(template.body, vars) };
}

// Structured exactly like sendSummaryToGuardians (src/lib/parent-email-send.ts):
// per-guardian try/catch, one ParentEmailLog row per attempt regardless of
// outcome, so a bad address for one family never blocks the rest of the batch.
export async function sendBulkStatusUpdates(
  eventId: string,
  participantIds: string[],
  sentByUserId: string,
): Promise<BulkStatusSendResult[]> {
  const event = await prisma.event.findUnique({ where: { id: eventId } });
  if (!event) throw new Error("event_not_found");
  // The event's case: with the link to the portal / the participant's page when it uses the portal.
  const purposeKey = eventTemplateKey(event, MAIL_HELPER_BULK_STATUS_PURPOSE_KEY);

  const senderEmail = event.senderEmail;
  const documentTypes = await getActiveDocumentTypes(eventId);
  const sentByUser = await prisma.user.findUnique({ where: { id: sentByUserId } });
  const sender = senderIdentity(sentByUser, "Pošta tábora");

  const { subject: templateSubject, body: templateBody } = await resolveEmailTemplate(
    eventId,
    purposeKey
  );

  const results: BulkStatusSendResult[] = [];
  // Documents set for this e-mail in Nastavení akce -> Pošta (fixed ones exported once).
  const attachIds = attachmentIdsFor(event, purposeKey);
  const staticPdfs = new Map<string, Promise<Buffer>>();
  const files = senderEmail ? await templateFiles(event.organizationId, eventId, purposeKey) : [];

  for (const participantId of participantIds) {
    const participant = await prisma.participant.findUnique({
      where: { id: participantId },
      include: { guardians: { where: { receivesCommunications: true } } },
    });
    // Only this event's participants (ids come from the request).
    if (!participant || participant.eventId !== eventId || participant.guardians.length === 0) continue;

    const docs = senderEmail ? await documentAttachmentsFor(participantId, event, attachIds, sentByUserId, staticPdfs) : null;
    const vars = { ...(await bulkStatusVars(participant, event, sender, documentTypes, usesPortalLink(templateSubject, templateBody))), attachments_list: [...(docs?.attachedDocumentNames ?? []), ...files.map((f) => f.filename)].join(", ") };
    const subject = substituteVariables(templateSubject, vars);
    const body = substituteVariables(templateBody, vars);

// One e-mail for all of a participant's receiving guardians (2026-12-05): all in To as equal
    // addressees, so everybody sees who else got it (CC stays for the oddíl copies). Each guardian's log row still says sent / failed (the same result).
    const toAll = [...new Set(participant.guardians.map((g) => g.email.trim().toLowerCase()))];
    let groupSend: Promise<void> | null = null;
    for (const guardian of participant.guardians) {
      if (!senderEmail) {
        await prisma.parentEmailLog.create({
          data: {
            participantId,
            guardianId: guardian.id,
            purposeKey,
            status: "failed",
            errorMessage: "sender_not_configured",
            sentByUserId,
            subject,
          },
        });
        results.push({ participantId, guardianId: guardian.id, guardianEmail: guardian.email, status: "failed", errorMessage: "sender_not_configured" });
        continue;
      }

      try {
        groupSend ??= sendEmailWithOptionalAttachment({ to: toAll.join(", "), fromName: sender.name, senderEmail, subject, body, attachments: [...(docs?.attachments ?? []), ...files] });
        await groupSend;
        await prisma.parentEmailLog.create({
          data: {
            participantId,
            guardianId: guardian.id,
            purposeKey,
            status: "sent",
            sentByUserId,
            subject,
          },
        });
        results.push({ participantId, guardianId: guardian.id, guardianEmail: guardian.email, status: "sent" });
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        await prisma.parentEmailLog.create({
          data: {
            participantId,
            guardianId: guardian.id,
            purposeKey,
            status: "failed",
            errorMessage,
            sentByUserId,
            subject,
          },
        });
        results.push({ participantId, guardianId: guardian.id, guardianEmail: guardian.email, status: "failed", errorMessage });
      }
    }
  }

  return results;
}
