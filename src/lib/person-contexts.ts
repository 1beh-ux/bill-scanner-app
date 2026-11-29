// The Osoba page's event contexts (2026-11-29, docs/person-views-analysis-2026-11-29.md): for each registration of
// the person, which organization fields that event uses (any active event field of that key), which REQUIRED ones
// are empty for this person (the portal's rule: asked, required, not calculated), its status, category, price and
// documents. Read only.
import { prisma } from "@/lib/prisma";
import { requiredEventFields, templateRules } from "@/lib/portal-server";
import { askedFields } from "@/lib/registration-fields";
import { docState } from "@/lib/registration-status";
import { profileDocuments } from "@/lib/person-documents";
import { detailsDocuments } from "@/lib/details-documents";
import { documentDisplayName, type DocumentTypeData } from "@/lib/mail-reply-template";
import { effectivePriceCzk } from "@/lib/document-variables";
import { withMembers } from "@/lib/children";

export type PersonContext = {
  participantId: string;
  eventId: string;
  eventName: string;
  current: boolean;
  status: string;
  used: string[];
  missing: string[];
  price: number | null;
  docs: { name: string; state: "received" | "pending" | "rejected" | "none" }[];
};

export async function personContexts(child: { id: string; organizationId: string; isAdult: boolean }, values: Record<string, string>): Promise<PersonContext[]> {
  const participants = await prisma.participant.findMany({ where: { childId: child.id }, include: { event: true, guardians: true, documents: true }, orderBy: { event: { startDate: "desc" } } });
  if (!participants.length) return [];
  const eventIds = [...new Set(participants.map((p) => p.eventId))];
  const [eventFields, rules, allFields, docTypes, fromProfile, fromDetails] = await Promise.all([
    requiredEventFields(eventIds),
    templateRules(child.organizationId),
    prisma.eventParticipantField.findMany({ where: { eventId: { in: eventIds }, active: true }, select: { eventId: true, key: true } }),
    prisma.eventListItem.findMany({ where: { eventId: { in: eventIds }, kind: "document", active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    profileDocuments(participants),
    detailsDocuments(participants.map((p) => p.id)),
  ]);
  const today = new Date();
  const out: PersonContext[] = [];
  for (const p of participants) {
    const asked = askedFields(eventFields.filter((f) => f.eventId === p.eventId), rules, child.isAdult);
    const missing = asked.filter((f) => f.source === "profile" && f.required !== false && f.fieldType !== "calculated" && !(values[f.key] ?? "").trim()).map((f) => f.key);
    const docs = [...p.documents, ...(fromProfile.get(p.id) ?? []), ...(fromDetails.get(p.id) ?? [])];
    let price: number | null = null;
    try {
      price = effectivePriceCzk({ ...p, customFieldValues: p.customFieldValues as Record<string, string> | null }, await withMembers(p.event));
    } catch {}
    out.push({
      participantId: p.id,
      eventId: p.eventId,
      eventName: p.event.name,
      current: p.event.status === "active" && p.event.endDate >= today,
      status: p.registrationStatus,
      used: [...new Set(allFields.filter((f) => f.eventId === p.eventId).map((f) => f.key))],
      missing,
      price,
      docs: docTypes
        .filter((d) => d.eventId === p.eventId && !(d.data as DocumentTypeData | null)?.staticAttachment)
        .map((d) => ({ name: documentDisplayName({ ...d, data: d.data as DocumentTypeData | null }), state: docState(docs, d.id).state })),
    });
  }
  return out;
}
