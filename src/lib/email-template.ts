import { orgIdOfEvent } from "@/lib/org-owner";
import { prisma } from "@/lib/prisma";
import type { ModuleKey } from "@/generated/prisma";
import {
  PARENT_SUMMARY_PURPOSE_KEY,
  MAIL_HELPER_BULK_STATUS_PURPOSE_KEY,
  MAIL_HELPER_REPLY_PURPOSE_KEY,
  REGISTRATION_ACCEPTANCE_PURPOSE_KEY,
  REGISTRATION_ACCEPTANCE_PAGE_PURPOSE_KEY,
  REGISTRATION_ACCEPTANCE_PORTAL_PURPOSE_KEY,
  MEMBERSHIP_OFFER_PURPOSE_KEY,
  MAIL_HELPER_BULK_STATUS_LINK_PURPOSE_KEY,
  PARTICIPANT_OPEN_EMAIL_PURPOSE_KEY,
  PORTAL_LINK_PURPOSE_KEY,
  PORTAL_INVITATION_PURPOSE_KEY,
  PORTAL_REMINDER_PURPOSE_KEY,
  TICKET_ORDER_PURPOSE_KEY,
  TICKET_SEND_PURPOSE_KEY,
  TICKET_CANCEL_PURPOSE_KEY,
  TICKET_REMINDER_PURPOSE_KEY,
  TICKET_TABLE_PURPOSE_KEY,
  TICKET_DOCUMENT_PURPOSE_KEY,
  isCustomPurpose,
  isTicketPurpose,
} from "@/lib/email-template-purpose-keys";

// Re-exported for existing server-side callers -- client components must
// import these from email-template-purpose-keys.ts directly instead (see
// that file's comment): this module pulls in prisma and can't be imported
// from a "use client" component without leaking a Node-only dependency
// (pg's `dns` usage) into the browser bundle.
export {
  PARENT_SUMMARY_PURPOSE_KEY,
  MAIL_HELPER_BULK_STATUS_PURPOSE_KEY,
  MAIL_HELPER_REPLY_PURPOSE_KEY,
  REGISTRATION_ACCEPTANCE_PURPOSE_KEY,
};

// Exported for scripts/fix-registration-acceptance-template.ts, which needs to know
// the real default text without duplicating it.
export const PURPOSE_DEFAULTS: Record<string, { subject: string; body: string }> = {
  // Veřejná akce (docs/public-event-tickets-spec.md), sent automatically from src/lib/tickets-server.ts.
  [TICKET_ORDER_PURPOSE_KEY]: {
    subject: "Objednávka vstupenek č. {{order_number}} – {{event_name}}",
    body: `Dobrý den,

děkujeme za objednávku vstupenek na {{event_name}} ({{event_date}}, {{event_place}}).

Objednáno: {{order_items}}
Celkem k úhradě: {{order_total}}

Platba převodem:
Číslo účtu: {{payment_account}}
Variabilní symbol: {{variable_symbol}}
Částka: {{order_total}}

QR kód pro platbu z mobilní aplikace banky je v příloze. Jakmile platba dorazí, pošleme vám vstupenky e-mailem.

{{signature}}`,
  },
  [TICKET_SEND_PURPOSE_KEY]: {
    subject: "Vaše vstupenky – {{event_name}}",
    body: `Dobrý den,

platba za objednávku č. {{order_number}} dorazila, děkujeme. V příloze posíláme vstupenky ({{ticket_count}}) – každá strana PDF je jedna vstupenka s vlastním QR kódem. Ukažte je u vchodu vytištěné nebo v telefonu; každý kód platí pro jeden vstup.

{{event_name}}, {{event_date}}, {{event_place}}

Těšíme se na vás.
{{signature}}`,
  },
  [TICKET_TABLE_PURPOSE_KEY]: {
    subject: "Váš stůl – {{event_name}}",
    body: `Dobrý den,

posíláme konečné rozsazení na {{event_name}} ({{event_date}}, {{event_place}}): vaše místa k objednávce č. {{order_number}} ({{order_items}}) jsou u stolu č. **{{table}}**.

Pokud se číslo liší od toho na vstupence, platí to v tomto e-mailu. Čísla najdete i přímo na stolech.

Těšíme se na vás.
{{signature}}`,
  },
  [TICKET_REMINDER_PURPOSE_KEY]: {
    subject: "Připomínka platby – objednávka č. {{order_number}} – {{event_name}}",
    body: `Dobrý den,

vaši objednávku vstupenek č. {{order_number}} na {{event_name}} ({{order_items}}) zatím nemáme zaplacenou. Pokud jste už platili, děkujeme a tento e-mail prosím ignorujte – platba se k nám může pár dní nést.

Platba převodem:
Číslo účtu: {{payment_account}}
Variabilní symbol: {{variable_symbol}}
Částka: {{order_total}}

{{payment_qr}}

Nezaplacené objednávky po čase rušíme, aby se vstupenky vrátily do prodeje.

{{signature}}`,
  },
  [TICKET_CANCEL_PURPOSE_KEY]: {
    subject: "Zrušení objednávky č. {{order_number}} – {{event_name}}",
    body: `Dobrý den,

vaše objednávka vstupenek č. {{order_number}} na {{event_name}} ({{order_items}}) byla zrušena a vstupenky z ní už neplatí.

Pokud jste už platili, ozvěte se nám prosím na {{sender_email}} kvůli vrácení peněz.

{{signature}}`,
  },
  // The ticket page: markdown, {{ticket_qr}} = the check-in QR image (on a line of its own).
  [TICKET_DOCUMENT_PURPOSE_KEY]: {
    subject: "Vstupenka",
    body: `# {{event_name}}

**{{event_date}}** · {{event_place}}

## Vstupenka {{ticket_no}}/{{ticket_count}} – {{price_type}}

{{ticket_qr}}

Kód: **{{ticket_code}}**

Objednávka č. {{order_number}} · {{buyer_name}}

Vstupenku ukažte u vchodu (vytištěnou nebo v telefonu). Každý kód platí pro jeden vstup.

{{organization_name}}`,
  },
  // Parent portal link (src/app/api/children/portal-email/route.ts) -- org level, no event.
  [PORTAL_LINK_PURPOSE_KEY]: {
    subject: "Odkaz do portálu rodičů – {{child_name}}",
    body: `Dobrý den,

posíláme odkaz do portálu rodičů pro {{child_name}}:

{{portal_link}}

V portálu uvidíte údaje dítěte, můžete je opravit a přihlásit dítě na akce, které jsou právě otevřené. Při prvním otevření budete požádáni o datum narození dítěte. Odkaz prosím nikomu dalšímu neposílejte.

S pozdravem
{{signature}}`,
  },
  // Reminder for invited people who haven't registered (2026-12-18, src/lib/invite-reminder.ts).
  [PORTAL_REMINDER_PURPOSE_KEY]: {
    subject: "Připomínka: přihláška na {{event_name}} – {{child_name}}",
    body: `Dobrý den,

před časem jsme vám poslali odkaz do našeho rodinného portálu. Přihlášku na {{event_name}} pro {{child_name}} u nás zatím nemáme.{{#registration_deadline}} Přihlásit se můžete do {{registration_deadline}}.{{/registration_deadline}}

Přihlásit se můžete tady:

{{portal_link}}

Pokud se tentokrát nezúčastníte, tento e-mail prosím ignorujte.

{{signature}}`,
  },
  // Yearly invitation / onboarding existing people (slice 4 #12) -- same send as the link.
  [PORTAL_INVITATION_PURPOSE_KEY]: {
    subject: "Rodinný portál – {{child_name}}",
    body: `Dobrý den,

posíláme odkaz do našeho rodinného portálu pro {{child_name}}:

{{portal_link}}

Co v portálu najdete:
- údaje o členech rodiny a kontakty na zákonné zástupce — můžete je sami opravit,
- přihlášky na akce, které jsou právě otevřené, a stav těch, na které jste přihlášeni (dokumenty, platba),
- přehled akcí, kterých jste se účastnili v minulých letech (sekce „Historie“).

Při prvním otevření se portál zeptá na datum narození některého člena rodiny — tím ověříme, že jde o vás. Na stejném zařízení se pak už ptát nebude.

Členství na nový rok obnovíte přímo v portálu: u členství na nový rok klikněte na „Obnovit členství“, zaškrtněte, koho přihlašujete, a potvrďte. Cenu uvidíte předem.

Odkaz prosím nikomu dalšímu neposílejte.

S pozdravem
{{signature}}`,
  },
  // Pošta reply (the subject is always "Re: <their subject>", so only the body
  // is edited). Empty {{questionnaire_line}}/{{note}} lines collapse on send.
  [MAIL_HELPER_REPLY_PURPOSE_KEY]: {
    subject: "Re: …",
    body: `Dobrý den,

Děkujeme za zaslání a posíláme potvrzení o aktuálním stavu dokumentů:

{{document_checklist}}

{{questionnaire_line}}

{{note}}

Děkujeme za důvěru,

{{signature}}`,
  },
  [PARENT_SUMMARY_PURPOSE_KEY]: {
    subject: "Souhrn zdravotních záznamů – {{child_name}} – {{camp_name}}",
    body: `Dobrý den,

v příloze zasíláme souhrn zdravotních záznamů pro {{child_name}} z akce {{camp_name}} ({{date_range}}).

S pozdravem,
{{sender_name}}`,
  },
  [MAIL_HELPER_BULK_STATUS_PURPOSE_KEY]: {
    subject: "{{camp_name}} | Stav dokumentů ({{participant_name}})",
    body: `Dobrý den,

posíláme průběžnou informaci ke stavu podkladů pro dítě: {{participant_name}}

{{document_checklist}}

Pokud něco chybí, prosím o poslání v odpovědi na tento email.

{{questionnaire_line}}

Děkujeme,
{{sender_name}}`,
  },
  [MAIL_HELPER_BULK_STATUS_LINK_PURPOSE_KEY]: {
    subject: "{{camp_name}} | Stav dokumentů ({{participant_name}})",
    body: `Dobrý den,

posíláme průběžnou informaci ke stavu podkladů pro: {{participant_name}}

{{document_checklist}}

{{details_link_line}}

Kdyby cokoli nebylo jasné, odpovězte prosím na tento e-mail.

Děkujeme,
{{sender_name}}`,
  },
  [MEMBERSHIP_OFFER_PURPOSE_KEY]: {
    subject: "Členství v {{organization_name}} – {{participant_name}}",
    body: `Dobrý den,

děkujeme za přihlášku {{participant_name}} na akci {{camp_name}}.

Rádi bychom vám nabídli členství v {{organization_name}}. Členové mají slevy na akce a vlastní rodinný portál, kde vidí všechny své přihlášky, dokumenty a platby na jednom místě.

Přihlášku ke členství jsme vám předvyplnili podle přihlášky na {{camp_name}} – stačí ji zkontrolovat a odeslat:
{{membership_offer_link}}
(Před předvyplněním se zeptá na datum narození.)

Po odeslání vám pošleme odkaz do rodinného portálu, kde uvidíte i přihlášku na {{camp_name}}.

S pozdravem
{{sender_name}}`,
  },
  [REGISTRATION_ACCEPTANCE_PORTAL_PURPOSE_KEY]: {
    subject: "Přijetí přihlášky: {{participant_name}} — {{camp_name}}",
    body: `Dobrý den,

s radostí potvrzujeme přijetí {{participant_name}} na akci {{camp_name}} ({{date_range}}).

{{details_link_line}}
V portálu u přihlášky uvidíte, co ještě chybí (údaje, dokumenty), a platbu – částku, účet, variabilní symbol, QR kód a jestli už dorazila.

V příloze najdete: {{attachments_list}}.

{{registration_deadline_line}}

Kdyby cokoli nebylo jasné, ozvěte se na {{sender_email}}.

S pozdravem
{{sender_name}}`,
  },
  [REGISTRATION_ACCEPTANCE_PAGE_PURPOSE_KEY]: {
    subject: "Přijetí přihlášky: {{participant_name}} — {{camp_name}}",
    body: `Dobrý den,

s radostí potvrzujeme přijetí {{participant_name}} na akci {{camp_name}} ({{date_range}}).

Pro tuto přihlášku jsme připravili osobní stránku: {{details_link}}
Při otevření se zeptá na datum narození přihlášeného. Najdete na ní:
- údaje, které ještě potřebujeme doplnit,
- dokumenty – co máme, co chybí, a kde je můžete nahrát,
- platbu (částka, účet, variabilní symbol a QR kód) a jestli už dorazila.

Stránka je jen pro tuto akci. Odkaz prosím nikomu dalšímu neposílejte.

V příloze najdete: {{attachments_list}}.

{{registration_deadline_line}}

Kdyby cokoli nebylo jasné, ozvěte se na {{sender_email}}.

S pozdravem
{{sender_name}}`,
  },
  [REGISTRATION_ACCEPTANCE_PURPOSE_KEY]: {
    // {{registration_deadline_line}} is a whole sentence (empty when the event has
    // no deadline -- see resolveVariables in document-variables.ts);
    // {{registration_deadline}} alone is just the date. {{attachments_list}} is
    // built from whatever actually got attached to this specific send.
    subject: "Přijetí registrace: {{participant_name}} — {{camp_name}}",
    body: `Dobrý den,

s radostí potvrzujeme přijetí {{participant_name}} na akci {{camp_name}}.

V příloze najdete: {{attachments_list}}.

{{registration_deadline_line}}

Kdyby cokoli nebylo jasné, ozvěte se na {{sender_email}}.

S pozdravem
{{sender_name}}`,
  },
};

// Back-compat default for callers that still pass no purposeKey.
export const DEFAULT_EMAIL_SUBJECT = PURPOSE_DEFAULTS[PARENT_SUMMARY_PURPOSE_KEY].subject;
export const DEFAULT_EMAIL_BODY = PURPOSE_DEFAULTS[PARENT_SUMMARY_PURPOSE_KEY].body;

function defaultsFor(purposeKey: string): { subject: string; body: string } {
  const defaults = PURPOSE_DEFAULTS[purposeKey];
  if (!defaults) throw new Error(`unknown_email_purpose_key: ${purposeKey}`);
  return defaults;
}

/** Which module's access grant should gate a given email-template purpose key. */
/**
 * The two personal signatures (Nastavení -> personal settings): `name` is the
 * From display name and {{sender_name}}; `signature` is the multi-line
 * signature for the e-mail text, {{signature}}, falling back to `name`.
 */
export function senderIdentity(
  user: { emailSignature: string | null; emailBodySignature: string | null; displayName: string } | null,
  fallback: string
): { name: string; signature: string } {
  const name = user?.emailSignature || user?.displayName || fallback;
  return { name, signature: user?.emailBodySignature || name };
}

// Acceptance / open e-mails belong to the central participant roster, which
// health or mail access reaches (same as the bulk-email send route).
export function modulesForEmailPurpose(purposeKey: string): ModuleKey[] {
  if (isTicketPurpose(purposeKey)) return ["tickets"];
  if (purposeKey === MAIL_HELPER_REPLY_PURPOSE_KEY) return ["mail"];
  // The document status e-mails belong to Účastníci (2026-10-26), like the acceptance.
  if (
    purposeKey === MAIL_HELPER_BULK_STATUS_PURPOSE_KEY ||
    purposeKey === MAIL_HELPER_BULK_STATUS_LINK_PURPOSE_KEY ||
    purposeKey === REGISTRATION_ACCEPTANCE_PURPOSE_KEY ||
    purposeKey === REGISTRATION_ACCEPTANCE_PAGE_PURPOSE_KEY ||
    purposeKey === REGISTRATION_ACCEPTANCE_PORTAL_PURPOSE_KEY ||
    purposeKey === MEMBERSHIP_OFFER_PURPOSE_KEY || purposeKey === PARTICIPANT_OPEN_EMAIL_PURPOSE_KEY || purposeKey === PORTAL_REMINDER_PURPOSE_KEY || isCustomPurpose(purposeKey)) return ["participants", "health", "mail"];
  return ["health"];
}

/**
 * The organization's default row for this purpose (organizationId null: the app template,
 * Aplikace -> Šablony aplikace), created on first read if missing.
 */
export async function getOrCreateOrgEmailTemplate(organizationId: string | null, purposeKey: string = PARENT_SUMMARY_PURPOSE_KEY) {
  const { subject, body } = defaultsFor(purposeKey);
  // A compound unique lookup can't take NULL: the app level goes by findFirst + create.
  if (organizationId === null) {
    const app = await prisma.emailTemplate.findFirst({ where: { organizationId: null, purposeKey } });
    return app ?? prisma.emailTemplate.create({ data: { purposeKey, subject, body, organizationId: null } });
  }
  return prisma.emailTemplate.upsert({
    where: { organizationId_purposeKey: { organizationId, purposeKey } },
    update: {},
    create: { purposeKey, subject, body, organizationId },
  });
}

/** Event override if one exists, otherwise the org default -- used at send time. */
export async function resolveEmailTemplate(
  eventId: string,
  purposeKey: string = PARENT_SUMMARY_PURPOSE_KEY
): Promise<{ subject: string; body: string }> {
  const override = await prisma.eventEmailTemplate.findUnique({
    where: { eventId_purposeKey: { eventId, purposeKey } },
  });
  if (override) return { subject: override.subject, body: override.body };

  const org = await getOrCreateOrgEmailTemplate(await orgIdOfEvent(eventId), purposeKey);
  return { subject: org.subject, body: org.body };
}

export function substituteVariables(text: string, vars: Record<string, string>): string {
  // TK2 (audit2): an event without a place drops its separator too -- "(15. 3. 2027)", not "(15. 3. 2027, )".
  // Here, not in the templates, because organizations keep their own stored copies of the old wording.
  let out = vars.event_place === "" ? text.replace(/(, | · )\{\{event_place\}\}/g, "") : text;
  // 2026-11-27: conditional text -- {{#key}}…{{/key}} only when the variable has a value, {{^key}}…{{/key}} only when
  // it's empty (e.g. {{#attachments_list}}V příloze posíláme…{{/attachments_list}}). An unknown key counts as empty.
  out = out.replace(/\{\{([#^])\s*([a-zA-Z0-9_]+)\s*\}\}([\s\S]*?)\{\{\/\s*\2\s*\}\}\n?/g, (_, mode: string, key: string, inner: string) => {
    const filled = !!vars[key]?.trim();
    return (mode === "#") === filled ? inner : "";
  });
  for (const [key, value] of Object.entries(vars)) {
    out = out.replaceAll(`{{${key}}}`, value);
  }
  return out;
}
