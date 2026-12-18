// Sending a parent-portal link (docs/registration-portal-spec.md F; family
// links: docs/registration-slice3-spec.md B). Same mechanics as the participant
// sends (src/lib/participant-bulk-email.ts): one template, variables per
// target, per-recipient try/catch, one log row per attempt -- and only ever
// from the compose page after an explicit confirm.
//
// A target is a child id, or "family:<familyId>" for a family's link (sent to
// every member's receiving guardians, each address once; {{child_name}} = the
// family name). Family sends are logged under every member that has that
// guardian address, so each member's detail lists it.
//
// Sending account: these sends belong to no event, so there is no
// Event.senderEmail to use. They go out from the SENDING ADMIN's own connected
// mailbox: the MailSenderAccount with the admin's own address, else the one
// they connected most recently. None connected = nothing is sent (the compose
// page says so before anything happens).
import { prisma } from "@/lib/prisma";
import { senderIdentity, substituteVariables } from "@/lib/email-template";
import { sendEmailWithOptionalAttachment } from "@/lib/mail";
import { templateFiles } from "@/lib/email-files";
import { newPortalToken, portalUrl } from "@/lib/portal-gate";
import { PORTAL_LINK_PURPOSE_KEY } from "@/lib/email-template-purpose-keys";
import { isActivePerson, linkRecipients, profileValues } from "@/lib/portal-rules";
import { adultAt } from "@/lib/children";
import { ADULT_CONDITION } from "@/lib/email-conditions";

// The template's "Dospělý / dítě" text variant (2026-11-29): adult = marked adult on the profile or 18+ today.
// A family counts as adult only when all its active members are. Before this, the invitation always got "dítě".
const isGrownUp = (c: { isAdult: boolean; dateOfBirth: Date | null }) => c.isAdult || adultAt(c.dateOfBirth, new Date());
const adultVar = (adult: boolean) => ({ [ADULT_CONDITION]: adult ? "ano" : "" });

type User = { id: string; organizationId: string; email: string; displayName: string; emailSignature: string | null; emailBodySignature: string | null };

export const FAMILY_TARGET_PREFIX = "family:";

/** The admin's own connected sending mailbox (see the file comment), or null. */
export async function orgSenderEmail(user: { id: string; email: string }): Promise<string | null> {
  const own = await prisma.mailSenderAccount.findUnique({ where: { email: user.email }, select: { email: true } });
  if (own) return own.email;
  const connected = await prisma.mailSenderAccount.findFirst({
    where: { connectedByUserId: user.id },
    orderBy: { connectedAt: "desc" },
    select: { email: true },
  });
  return connected?.email ?? null;
}

type Target = {
  id: string;
  name: string;
  token: string | null;
  // Receiving guardians, each address once.
  emails: string[];
  values: Record<string, string>;
  // {{organization_name}}: the family's / person's organization.
  organizationName: string;
  // Child ids a send to this address is logged under.
  logChildIds: (email: string) => string[];
};

const receiving = { guardians: { where: { receivesCommunications: true } } } as const;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * A child or a family as a send target (see the file comment). Inactive people
 * (slice 8 #2, "Už nebude chodit") are skipped: an inactive person = no target,
 * a family = only its active members' guardians (none active = no target).
 */
export async function loadTarget(id: string): Promise<Target | null> {
  if (id.startsWith(FAMILY_TARGET_PREFIX)) {
    const family = await prisma.family.findUnique({ where: { id: id.slice(FAMILY_TARGET_PREFIX.length) }, include: { members: { include: receiving }, organization: { select: { name: true } } } });
    const members = family?.members.filter(isActivePerson) ?? [];
    if (!family || members.length === 0) return null;
    return {
      id,
      name: family.name,
      token: family.portalToken,
      emails: linkRecipients(members),
      values: adultVar(members.every(isGrownUp)),
      organizationName: family.organization.name,
      logChildIds: (email) => members.filter((m) => m.guardians.some((g) => same(g.email, email))).map((m) => m.id),
    };
  }
  const child = await prisma.child.findUnique({ where: { id }, include: { ...receiving, organization: { select: { name: true } } } });
  if (!child || !isActivePerson(child)) return null;
  return { id, name: child.name, token: child.portalToken, emails: child.guardians.map((g) => g.email), values: { ...profileValues(child), ...adultVar(isGrownUp(child)) }, organizationName: child.organization.name, logChildIds: () => [child.id] };
}

/** Creates the target's link when it has none yet -- or always a new one (`fresh`: the old link stops working). */
export async function ensureToken(target: Target, fresh = false): Promise<string> {
  if (target.token && !fresh) return target.token;
  const token = newPortalToken();
  if (target.id.startsWith(FAMILY_TARGET_PREFIX)) await prisma.family.update({ where: { id: target.id.slice(FAMILY_TARGET_PREFIX.length) }, data: { portalToken: token } });
  else await prisma.child.update({ where: { id: target.id }, data: { portalToken: token } });
  return token;
}

function vars(target: Target, link: string, user: User, senderEmail: string | null): Record<string, string> {
  const sender = senderIdentity(user, "Tábor");
  return {
    // A child's profile fields are usable as {{key}} too, like participant fields elsewhere.
    ...target.values,
    child_name: target.name,
    organization_name: target.organizationName,
    portal_link: link,
    sender_name: sender.name,
    signature: sender.signature,
    sender_email: senderEmail ?? "",
  };
}

/** The e-mail for one target exactly as the send would fill it -- without creating a link that doesn't exist yet. */
export async function previewPortalEmail(opts: { childId: string; subject: string; body: string; user: User; req: Request; noLinkYet: string }) {
  const target = await loadTarget(opts.childId);
  if (!target) return null;
  const senderEmail = await orgSenderEmail(opts.user);
  const link = (target.token ? await portalUrl(target.token) : null) ?? opts.noLinkYet;
  const v = vars(target, link, opts.user, senderEmail);
  return {
    subject: substituteVariables(opts.subject, v),
    body: substituteVariables(opts.body, v),
    recipients: target.emails,
  };
}

/** Sends the link to every receiving guardian of each target (a missing link is created first). */
// senderEmail / extraVars (2026-12-18): the invitation reminder sends from the event's mailbox, with the event's name.
export async function sendPortalLinks(opts: { childIds: string[]; subject: string; body: string; user: User; req?: Request; purposeKey?: string; senderEmail?: string; extraVars?: Record<string, string> }) {
  const senderEmail = opts.senderEmail ?? (await orgSenderEmail(opts.user));
  if (!senderEmail) throw new Error("sender_not_connected");
  const sender = senderIdentity(opts.user, "Tábor");
  const attachments = await templateFiles(opts.user.organizationId, null, opts.purposeKey ?? PORTAL_LINK_PURPOSE_KEY);
  let sent = 0;
  let failed = 0;
  let noRecipients = 0;
  for (const id of opts.childIds) {
    const target = await loadTarget(id);
    if (!target) continue;
    if (target.emails.length === 0) {
      noRecipients++;
      continue;
    }
    const link = await portalUrl(await ensureToken(target));
    if (!link) {
      // No portal address configured (SEC-SIM1): never mail a link built from the request.
      console.warn("[portal-email] no portal base configured; link not sent");
      failed++;
      continue;
    }
    const v = { ...vars(target, link, opts.user, senderEmail), ...opts.extraVars };
    const subject = substituteVariables(opts.subject, v);
    const body = substituteVariables(opts.body, v);
// One e-mail for all of a participant's receiving guardians (2026-12-05): all in To as equal
    // addressees, so everybody sees who else got it (CC stays for the oddíl copies). Each guardian's log row still says sent / failed (the same result).
    let groupSend: Promise<void> | null = null;
    for (const email of target.emails) {
      const log = { email, purposeKey: opts.purposeKey ?? PORTAL_LINK_PURPOSE_KEY, sentByUserId: opts.user.id, subject };
      const childIds = target.logChildIds(email);
      try {
        groupSend ??= sendEmailWithOptionalAttachment({ to: target.emails.join(", "), fromName: sender.name, senderEmail, subject, body, attachments });
        await groupSend;
        await prisma.childEmailLog.createMany({ data: childIds.map((childId) => ({ ...log, childId, status: "sent" as const })) });
        sent++;
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        await prisma.childEmailLog.createMany({ data: childIds.map((childId) => ({ ...log, childId, status: "failed" as const, errorMessage })) });
        failed++;
      }
    }
  }
  return { sent, failed, noRecipients };
}
