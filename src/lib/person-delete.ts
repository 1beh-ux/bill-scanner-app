// Deleting a person from Lidé (2026-11-29, e.g. test people): organization admins only. First a preview of
// everything that goes with them (registrations with links, documents, guardians, e-mail log, pending changes),
// then the delete itself. Registrations go through deleteParticipantCascade (bank payments stay, unlinked); files
// are removed after the rows (an orphaned file is harmless). Payers/vehicles linked to the person stay, unlinked.
import { prisma } from "@/lib/prisma";
import { billsBucket } from "@/lib/gcs";
import { deleteParticipantCascade } from "@/lib/participant-delete";

export type PersonDeletePreview = {
  registrations: { id: string; eventId: string; eventName: string; isTest: boolean; status: string }[];
  documents: number;
  guardians: number;
  emailLogs: number;
  pendingChanges: number;
  linkedPayers: number;
  vehicles: number;
  family: string | null;
};

export async function personDeletePreview(childId: string): Promise<PersonDeletePreview | null> {
  const c = await prisma.child.findUnique({
    where: { id: childId },
    select: {
      family: { select: { name: true } },
      participants: { select: { id: true, registrationStatus: true, event: { select: { id: true, name: true, isTest: true } } } },
      _count: { select: { documents: true, guardians: true, emailLogs: true, changes: true, authors: true, vehicles: true } },
    },
  });
  if (!c) return null;
  return {
    registrations: c.participants.map((p) => ({ id: p.id, eventId: p.event.id, eventName: p.event.name, isTest: p.event.isTest, status: p.registrationStatus })),
    documents: c._count.documents,
    guardians: c._count.guardians,
    emailLogs: c._count.emailLogs,
    pendingChanges: c._count.changes,
    linkedPayers: c._count.authors,
    vehicles: c._count.vehicles,
    family: c.family?.name ?? null,
  };
}

/** Deletes the person and everything of theirs (see the file comment). */
export async function deletePerson(childId: string): Promise<void> {
  const participants = await prisma.participant.findMany({ where: { childId }, select: { id: true } });
  for (const p of participants) await deleteParticipantCascade(p.id);
  const files = await prisma.personDocument.findMany({ where: { childId }, select: { gcsPath: true } });
  const familyId = (await prisma.child.findUnique({ where: { id: childId }, select: { familyId: true } }))?.familyId ?? null;
  await prisma.$transaction(async (tx) => {
    await tx.personDocument.deleteMany({ where: { childId } });
    // Guardians, pending changes, the e-mail log and event roles cascade; payers and vehicles are unlinked.
    await tx.child.delete({ where: { id: childId } });
  });
  // Their own family, when it's left with no members, goes too (it would be an empty card in Rodiny).
  if (familyId) await prisma.family.deleteMany({ where: { id: familyId, members: { none: {} } } }).catch(() => {});
  await Promise.all(files.filter((f) => f.gcsPath).map((f) => billsBucket.file(f.gcsPath).delete().catch(() => {})));
}
