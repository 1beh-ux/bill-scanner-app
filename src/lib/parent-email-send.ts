import { prisma } from "@/lib/prisma";
import { resolveEmailTemplate, senderIdentity, substituteVariables, PARENT_SUMMARY_PURPOSE_KEY } from "@/lib/email-template";
import { generateParticipantSummaryPdf } from "@/lib/parent-summary-pdf";
import { sendEmailWithOptionalAttachment } from "@/lib/mail";
import { templateFiles } from "@/lib/email-files";
import { attachmentIdsFor } from "@/lib/email-attachments";
import { documentAttachmentsFor } from "@/lib/participant-bulk-email";
import { formatDateRange, resolveVariables, resolveContactEmail, usesPortalLink } from "@/lib/document-variables";

export interface GuardianSendResult {
  guardianId: string;
  guardianEmail: string;
  status: "sent" | "failed";
  errorMessage?: string;
}

export { formatDateRange };

/** Resolved subject + body with the same variable substitution the real send uses, for a pre-send preview. */
export async function resolveEmailPreview(
  participantId: string,
  sender: { name: string; signature: string },
  // A template being edited (settings preview); default = the saved one.
  template?: { subject: string; body: string }
): Promise<{ subject: string; body: string }> {
  const participant = await prisma.participant.findUnique({
    where: { id: participantId },
    include: { event: true, guardians: true },
  });
  if (!participant) throw new Error("participant_not_found");

  const { subject: templateSubject, body: templateBody } =
    template ?? (await resolveEmailTemplate(participant.eventId, PARENT_SUMMARY_PURPOSE_KEY));
  // Every documents-flagged participant field (custom/builtin/guardian/
  // computed) is usable here too, same {{key}} as document merge -- the
  // fixed vars below take precedence on any collision.
  const { text: fieldVars } = await resolveVariables(
    { ...participant, customFieldValues: participant.customFieldValues as Record<string, string> | null },
    participant.event,
    "email"
  );
  const vars = {
    ...fieldVars,
    child_name: participant.name,
    camp_name: participant.event.name,
    date_range: formatDateRange(participant.event.startDate, participant.event.endDate),
    sender_name: sender.name,
    signature: sender.signature,
    contact_email: resolveContactEmail(participant),
  };
  return {
    subject: substituteVariables(templateSubject, vars),
    body: substituteVariables(templateBody, vars),
  };
}

/**
 * Sends the participant's summary PDF to their guardians (all
 * receivesCommunications=true ones, or a specific subset for a resend) and
 * writes one ParentEmailLog row per guardian regardless of outcome --
 * per-recipient failure isolation, same principle as the bills/participants
 * bulk routes.
 */
export async function sendSummaryToGuardians(
  participantId: string,
  sentByUserId: string,
  guardianIds?: string[]
): Promise<GuardianSendResult[]> {
  const participant = await prisma.participant.findUnique({
    where: { id: participantId },
    include: {
      event: true,
      guardians: guardianIds
        ? { where: { id: { in: guardianIds } } }
        : { where: { receivesCommunications: true } },
    },
  });
  if (!participant) throw new Error("participant_not_found");
  if (participant.guardians.length === 0) return [];

  const senderEmail = participant.event.senderEmail;
  if (!senderEmail) {
    const results: GuardianSendResult[] = [];
    for (const guardian of participant.guardians) {
      await prisma.parentEmailLog.create({
        data: {
          participantId,
          guardianId: guardian.id,
          purposeKey: PARENT_SUMMARY_PURPOSE_KEY,
          status: "failed",
          errorMessage: "sender_not_configured",
          sentByUserId,
        },
      });
      results.push({ guardianId: guardian.id, guardianEmail: guardian.email, status: "failed", errorMessage: "sender_not_configured" });
    }
    return results;
  }

  const sentByUser = await prisma.user.findUnique({ where: { id: sentByUserId } });
  const sender = senderIdentity(sentByUser, "Zdravotník");

  const { subject: templateSubject, body: templateBody } = await resolveEmailTemplate(
    participant.eventId,
    PARENT_SUMMARY_PURPOSE_KEY
  );
  const { text: fieldVars } = await resolveVariables(
    { ...participant, customFieldValues: participant.customFieldValues as Record<string, string> | null },
    participant.event,
    "email",
    usesPortalLink(templateSubject, templateBody)
  );
  // Documents set for this e-mail in Nastavení akce -> Pošta, next to the summary PDF.
  const docs = await documentAttachmentsFor(participantId, participant.event, attachmentIdsFor(participant.event, PARENT_SUMMARY_PURPOSE_KEY), sentByUserId, new Map());
  const files = await templateFiles(participant.event.organizationId, participant.eventId, PARENT_SUMMARY_PURPOSE_KEY);
  const vars = {
    ...fieldVars,
    child_name: participant.name,
    camp_name: participant.event.name,
    date_range: formatDateRange(participant.event.startDate, participant.event.endDate),
    sender_name: sender.name,
    signature: sender.signature,
    contact_email: resolveContactEmail(participant),
    attachments_list: [...docs.attachedDocumentNames, ...files.map((f) => f.filename)].join(", "),
  };
  const subject = substituteVariables(templateSubject, vars);
  const body = substituteVariables(templateBody, vars);

  let pdf: { buffer: Buffer; gcsPath: string; filename: string } | null = null;
  let pdfError: string | null = null;
  try {
    pdf = await generateParticipantSummaryPdf(participantId);
  } catch (err) {
    pdfError = err instanceof Error ? err.message : String(err);
  }

  const results: GuardianSendResult[] = [];
  // One e-mail for all receiving guardians, all in To (2026-12-05); each guardian's log row has the same result.
  const toAll = [...new Set(participant.guardians.map((g) => g.email.trim().toLowerCase()))];
  let groupSend: Promise<void> | null = null;
  for (const guardian of participant.guardians) {
    if (!pdf) {
      await prisma.parentEmailLog.create({
        data: {
          participantId,
          guardianId: guardian.id,
          purposeKey: PARENT_SUMMARY_PURPOSE_KEY,
          status: "failed",
          errorMessage: pdfError ?? "pdf_generation_failed",
          sentByUserId,
          subject,
        },
      });
      results.push({ guardianId: guardian.id, guardianEmail: guardian.email, status: "failed", errorMessage: pdfError ?? "pdf_generation_failed" });
      continue;
    }

    try {
      groupSend ??= sendEmailWithOptionalAttachment({
        to: toAll.join(", "),
        fromName: sender.name,
        senderEmail,
        subject,
        body,
        attachments: [{ buffer: pdf.buffer, filename: pdf.filename, mimeType: "application/pdf" }, ...docs.attachments, ...files],
      });
      await groupSend;
      await prisma.parentEmailLog.create({
        data: {
          participantId,
          guardianId: guardian.id,
          purposeKey: PARENT_SUMMARY_PURPOSE_KEY,
          status: "sent",
          sentByUserId,
          pdfGcsPath: pdf.gcsPath,
          // Same PDF for every guardian: storage counts each path once.
          sizeBytes: BigInt(pdf.buffer.length),
          subject,
        },
      });
      results.push({ guardianId: guardian.id, guardianEmail: guardian.email, status: "sent" });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      await prisma.parentEmailLog.create({
        data: {
          participantId,
          guardianId: guardian.id,
          purposeKey: PARENT_SUMMARY_PURPOSE_KEY,
          status: "failed",
          errorMessage,
          sentByUserId,
          pdfGcsPath: pdf.gcsPath,
          // Same PDF for every guardian: storage counts each path once.
          sizeBytes: BigInt(pdf.buffer.length),
          subject,
        },
      });
      results.push({ guardianId: guardian.id, guardianEmail: guardian.email, status: "failed", errorMessage });
    }
  }

  return results;
}
