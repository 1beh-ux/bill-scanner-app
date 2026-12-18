// Reminder for invited people who haven't registered (2026-12-18). An event open in the parent portal (portal
// event or membership year, "Otevřeno pro přihlášky", before its deadline) with inviteReminderDays = N: people the
// event is open for (eligibility, "jen děti"), active, not registered in it, who got a portal invitation / link
// e-mail since the event exists and at least N days ago, get the "Připomínka přihlášky" template once (per family
// when they're in one -- one e-mail with the family's link). Sent from the event's sending mailbox, logged like the
// other portal e-mails (Lidé → person → e-mails).
import { prisma } from "@/lib/prisma";
import { eligibilityFacts } from "@/lib/child-profile";
import { isEligible, readEligibility } from "@/lib/portal-rules";
import { readAudience } from "@/lib/public-registration";
import { eventSender } from "@/lib/auto-accept";
import { resolveEmailTemplate } from "@/lib/email-template";
import { FAMILY_TARGET_PREFIX, sendPortalLinks } from "@/lib/portal-email";
import { PORTAL_INVITATION_PURPOSE_KEY, PORTAL_LINK_PURPOSE_KEY, PORTAL_REMINDER_PURPOSE_KEY } from "@/lib/email-template-purpose-keys";

const DAY = 24 * 3600 * 1000;
const INVITES = [PORTAL_INVITATION_PURPOSE_KEY, PORTAL_LINK_PURPOSE_KEY];

/** Whether the event takes registrations in the portal now. */
export function portalOpenNow(e: { status: string; portalOpen: boolean; registrationConnected: boolean; kind: string; registrationDeadline: Date | null }, now: Date): boolean {
  const today = new Date(now.toISOString().slice(0, 10));
  return e.status === "active" && e.portalOpen && (e.registrationConnected || e.kind === "membership") && (!e.registrationDeadline || e.registrationDeadline >= today);
}

/**
 * People invited (since the event exists) who haven't registered: `due` = invited at least `days` ago and not
 * reminded yet; `invited` = all of them (Lidé's filter). Empty when the portal isn't open for the event.
 */
export async function invitedNotRegistered(eventId: string, days: number | null, now = new Date()): Promise<{ invited: string[]; due: string[]; reminded: number }> {
  const event = await prisma.event.findUniqueOrThrow({
    where: { id: eventId },
    select: { organizationId: true, createdAt: true, status: true, portalOpen: true, registrationConnected: true, kind: true, registrationDeadline: true, eligibility: true, publicAudience: true, modules: { where: { moduleKey: "portal", enabled: true }, select: { moduleKey: true } } },
  });
  const reminded = await prisma.inviteReminderSend.count({ where: { eventId } });
  if (!event.modules.length || !portalOpenNow(event, now)) return { invited: [], due: [], reminded };
  const [facts, registered, adults, invites, done] = await Promise.all([
    eligibilityFacts(event.organizationId),
    prisma.participant.findMany({ where: { eventId, childId: { not: null } }, select: { childId: true } }),
    prisma.child.findMany({ where: { organizationId: event.organizationId, isAdult: true }, select: { id: true } }),
    prisma.childEmailLog.groupBy({ by: ["childId"], where: { status: "sent", purposeKey: { in: INVITES }, sentAt: { gte: event.createdAt }, child: { organizationId: event.organizationId } }, _min: { sentAt: true } }),
    prisma.inviteReminderSend.findMany({ where: { eventId }, select: { childId: true } }),
  ]);
  const rule = readEligibility(event.eligibility);
  const taken = new Set(registered.map((r) => r.childId));
  const adultIds = new Set(adults.map((a) => a.id));
  const onlyChildren = readAudience(event.publicAudience) === "children";
  const firstInvite = new Map(invites.map((i) => [i.childId, i._min.sentAt!]));
  const sent = new Set(done.map((d) => d.childId));
  const invited = facts.filter((f) => firstInvite.has(f.childId) && !taken.has(f.childId) && isEligible(rule, f) && !(onlyChildren && adultIds.has(f.childId))).map((f) => f.childId);
  const due = days ? invited.filter((id) => !sent.has(id) && firstInvite.get(id)!.getTime() <= now.getTime() - days * DAY) : [];
  return { invited, due, reminded };
}

/** Every event with the reminder on: the due people's e-mails (family by family). Never throws. */
export async function sweepInviteReminders(now = new Date()): Promise<Record<string, number | string>> {
  const out: Record<string, number | string> = {};
  const events = await prisma.event.findMany({ where: { status: "active", inviteReminderDays: { not: null }, portalOpen: true }, select: { id: true, name: true, senderEmail: true, inviteReminderDays: true, registrationDeadline: true } });
  for (const e of events) {
    try {
      const { due } = await invitedNotRegistered(e.id, e.inviteReminderDays, now);
      if (!due.length) continue;
      const sender = await eventSender(e);
      // No usable mailbox: nothing is claimed, tried again next time.
      if (!sender) {
        out[e.id] = "no_sender";
        continue;
      }
      const user = await prisma.user.findUniqueOrThrow({ where: { id: sender.userId }, select: { id: true, organizationId: true, email: true, displayName: true, emailSignature: true, emailBodySignature: true } });
      const people = await prisma.child.findMany({ where: { id: { in: due } }, select: { id: true, familyId: true } });
      const targets = new Map<string, string[]>();
      for (const p of people) {
        const t = p.familyId ? `${FAMILY_TARGET_PREFIX}${p.familyId}` : p.id;
        targets.set(t, [...(targets.get(t) ?? []), p.id]);
      }
      const template = await resolveEmailTemplate(e.id, PORTAL_REMINDER_PURPOSE_KEY);
      const deadline = e.registrationDeadline ? e.registrationDeadline.toLocaleDateString("cs-CZ", { timeZone: "UTC" }) : "";
      let n = 0;
      for (const [target, childIds] of targets) {
        // Claimed first: a parallel sweep never sends the same reminder twice.
        const { count } = await prisma.inviteReminderSend.createMany({ data: childIds.map((childId) => ({ eventId: e.id, childId })), skipDuplicates: true });
        if (!count) continue;
        const r = await sendPortalLinks({ childIds: [target], subject: template.subject, body: template.body, user, purposeKey: PORTAL_REMINDER_PURPOSE_KEY, senderEmail: sender.email, extraVars: { event_name: e.name, registration_deadline: deadline } });
        n += r.sent;
      }
      out[e.id] = n;
    } catch (err) {
      out[e.id] = String(err).slice(0, 200);
    }
  }
  return out;
}
