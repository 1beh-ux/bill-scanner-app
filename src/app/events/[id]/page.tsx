"use client";

import { serialQueue } from "@/lib/serial-queue";
import PublicTextsEditor from "@/components/PublicTextsEditor";
import AppearanceEditor from "@/components/AppearanceEditor";
import { Fragment, useEffect, useState, use } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "@/lib/i18n";
import ListTemplateAdmin from "@/components/health/ListTemplateAdmin";
import PlanningEventSettings from "@/components/planning/PlanningEventSettings";
import KitchenSettings from "@/components/kitchen/KitchenSettings";
import { SettlementSettings } from "@/components/bills/SettlementLinks";
import ParticipantFieldAdmin from "@/components/participants/ParticipantFieldAdmin";
import AutomationSettings from "@/components/events/AutomationSettings";
import SheetExportsSettings from "@/components/events/SheetExportsSettings";
import EmailTemplateAdmin from "@/components/health/EmailTemplateAdmin";
import HealthNotesSettings from "@/components/health/HealthNotesSettings";
import SenderEmailField from "@/components/health/SenderEmailField";
import DriveSettingsTab from "@/components/events/DriveSettingsTab";
import EventCostCard from "@/components/usage/EventCostCard";
import { ClipboardList, CreditCard, Link2, Mail, Settings2, Ticket, Users, Wallet, Wrench } from "lucide-react";
import PortalSettings from "@/components/events/PortalSettings";
import PaymentSettings from "@/components/events/PaymentSettings";
import CustomEmailTemplates from "@/components/health/CustomEmailTemplates";
import TemplateMenu, { UsageLine } from "@/components/email/TemplateMenu";
import { EMAIL_GROUP_ORDER, EMAIL_KINDS, emailGroupOf, kindAllowed, kindForEvent, logKeyOf, templateEditHref } from "@/lib/email-kinds";
import PublicRegistrationSettings from "@/components/events/PublicRegistrationSettings";
import MembershipYearCard from "@/components/events/MembershipYearCard";
import MedsPageSettingsCard from "@/components/health/MedsPageSettings";
import PortalCardLayout from "@/components/events/PortalCardLayout";
import Link from "next/link";
import { useConfirm } from "@/components/ConfirmDialog";
import HelpLink from "@/components/HelpLink";
import TicketSettings from "@/components/tickets/TicketSettings";
import EventFieldsSummary from "@/components/fields/EventFieldsSummary";
import { TICKET_CANCEL_PURPOSE_KEY, TICKET_ORDER_PURPOSE_KEY, TICKET_REMINDER_PURPOSE_KEY, TICKET_SEND_PURPOSE_KEY, TICKET_TABLE_PURPOSE_KEY } from "@/lib/email-template-purpose-keys";
import { grantableModules, moduleChanges, PEOPLE_PARTS, sendsMail } from "@/lib/module-kinds";

type EventDetail = {
  id: string;
  name: string;
  // 2026-11-29: name for parents, QR payment message.
  publicTitle?: string | null;
  qrMessage?: string | null;
  isTest?: boolean;
  startDate: string;
  endDate: string;
  status: "active" | "closed";
  closedAt: string | null;
  driveIngestFolderId: string | null;
  driveExportFolderId: string | null;
  driveParticipantsFolderId: string | null;
  driveProcessedFolderId: string | null;
  driveDocSyncEnabled: boolean;
  statusExportEnabled: boolean;
  mailDoneLabelName: string | null;
  statusExportSheetId: string | null;
  statusExportLastSyncedAt: string | null;
  memberPriceCzk: number | null;
  nonMemberPriceCzk: number | null;
  registrationBankAccountNumber: string | null;
  registrationBankCode: string | null;
  mailQuestionnaireUrl: string | null;
  registrationDeadline: string | null;
  senderEmail: string | null;
  kind: "event" | "membership" | "public_event";
  membershipYear: number | null;
  membershipCheckYear: number | null;
  registrationConnected: boolean;
  peopleUnlinked: boolean;
  peopleLinkMode: "all" | "existing";
  portalOpen: boolean;
  eligibility: unknown;
  priceRules: unknown;
  publicRegistration: boolean;
  publicSlug: string | null;
  landingContent: string | null;
  publicHideHeader: boolean;
  publicContactEmail: string | null;
  publicAudience: string | null;
  detailsAfterAcceptance: boolean;
  autoAccept: "manual" | "accept" | "accept_send";
  autoSendReady?: boolean | null;
  publicBaseUrl?: string | null;
  location: string | null;
  portalInfo: string | null;
  paymentDocTypeId: string | null;
  bankCheckEnabled: boolean;
  bankAccountId: string | null;
};

type Category = {
  id: string;
  name: string;
  description: string | null;
  budgetAmount: string;
  isFromTemplate: boolean;
};

type ModuleKey = "bills" | "participants" | "adults" | "registration" | "portal" | "health" | "mail" | "planning" | "kitchen" | "bank" | "tickets";

type ModuleState = { moduleKey: ModuleKey; enabled: boolean };

type AccessRow = {
  id: string;
  displayName: string;
  email: string;
  role: "admin" | "accountant" | "user";
  access: Record<ModuleKey, boolean>;
};

const inputClass =
  "w-full rounded-lg border border-mist bg-paper-2 px-3 py-2 text-[14px] text-ink focus:outline-none focus:ring-1 focus:ring-ember";
const btnPrimary =
  "rounded-lg bg-ember px-4 py-2 text-[14px] font-medium text-white hover:bg-ember-hover disabled:opacity-50";

// Part 5/10 of the participants/settings/Health/Mail prompt: a left section list
// replaces the old horizontal tab row, regrouped by topic (the old grouping mixed
// event data, connections and templates on the same tab -- e.g. the sender mailbox
// used to appear on both "Zdraví" and "Pošta", camp fee lived under "Pošta"). Old
// `?tab=` values still work via OLD_TAB_MAP below -- nothing that links here needed
// to change, including bookmarks and the mail-oauth callback redirect.
// 2026-12-19: one structure for every event type, in groups (docs/tickets-settings-structure-2026-12-19.md):
// Základ · Přihlašování / Prodej · Účastníci · Platby · Komunikace · Provoz · Peníze a rozpočty · Propojení.
// Two levels (2026-12-19, doc part 3): the left menu = the groups; each group's page = its own sub-menu
// (TemplateMenu, the item in the URL hash #tpl-<item>). Old ?tab= values (and the checklist) land on the right item.
type Tab = "zaklad" | "prihlasovani" | "prodej" | "ucastnici" | "platby" | "komunikace" | "provoz" | "penize" | "propojeni";
const GROUPS: Tab[] = ["zaklad", "prihlasovani", "prodej", "ucastnici", "platby", "komunikace", "provoz", "penize", "propojeni"];
// Old section keys -> [group, item]. "prihlasovani" items also exist under "prodej" (ticket events) with the same ids.
const OLD_TAB_MAP: Record<string, [Tab, string?]> = {
  akce: ["zaklad", "akce"], moduly: ["zaklad", "moduly"], modules: ["zaklad", "moduly"], lide: ["zaklad", "pristup"], access: ["zaklad", "pristup"],
  prihlasky: ["prihlasovani", "typ"], portal: ["prihlasovani", "nabidka"], verejna: ["prihlasovani", "stranka"], vstupenky: ["prodej", "druhy"],
  ucastnici: ["ucastnici", "pole"], participants: ["ucastnici", "pole"], dokumenty: ["ucastnici", "dokumenty"], zdravi: ["ucastnici", "poznamky"], health: ["ucastnici", "poznamky"],
  platba: ["platby"], posta: ["komunikace"], mail: ["komunikace"],
  vchod: ["provoz", "vchod"], planovani: ["provoz", "plan"], kuchyne: ["provoz", "kuchyne"],
  uctenky: ["penize", "rozpocty"], categories: ["penize", "rozpocty"], vyuctovani: ["penize", "vyuctovani"],
  pripojeni: ["propojeni", "drive"], drive: ["propojeni", "drive"], slozky: ["propojeni", "slozky"],
  // Checklist targets (2026-12-21): the exact item. "stranka" / "typ" / "termin" sit in Prodej for ticket events
  // (the group guard switches Přihlašování -> Prodej, the hash stays).
  cena: ["platby", "cena"], potvrzeni: ["platby", "potvrzeni"], ucet: ["platby", "ucet"], schranka: ["komunikace", "schranka"],
  typ: ["prihlasovani", "typ"], termin: ["prihlasovani", "termin"], stranka: ["prihlasovani", "stranka"], druhy: ["prodej", "druhy"],
};
const resolveTab = (raw: string | null): [Tab, string?] => (raw && (GROUPS as string[]).includes(raw) ? [raw as Tab] : (raw && OLD_TAB_MAP[raw]) || ["zaklad"]);

export default function EventDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { t, role, isSuperAdmin, features } = useTranslations();
  const confirm = useConfirm();
  const isAdmin = role === "admin";
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const mailConnect = searchParams.get("mailConnect");
  const driveConnect = searchParams.get("driveConnect");

  const [tab, setTab] = useState<Tab>(() => resolveTab(requestedTab)[0]);
  // An old link's item (e.g. ?tab=vstupenky -> Prodej, Druhy a ceny): put into the hash, unless the link brings its own.
  useEffect(() => {
    const item = resolveTab(requestedTab)[1];
    if (item && !window.location.hash) window.location.replace(`${window.location.pathname}${window.location.search}#tpl-${item}`);
  }, [requestedTab]);
  /** Open a group (or an old section key -> its group + item); from the menu, the checklist, links inside. */
  const go = (target: string) => {
    const [group, item] = resolveTab(target);
    history.replaceState(null, "", `${window.location.pathname}?tab=${group}${item ? `#tpl-${item}` : ""}`);
    setTab(group);
    if (item) window.dispatchEvent(new HashChangeEvent("hashchange"));
  };
  const [moduleAccess, setModuleAccess] = useState<Record<string, boolean>>({});
  // Readiness checklist (2026-12-21): Drive under a real person's account, and where personal bills are paid.
  const [driveKind, setDriveKind] = useState<string | null>(null);
  const [settlementReady, setSettlementReady] = useState<{ treasurer: boolean; receiver: boolean } | null>(null);
  useEffect(() => {
    if (!Object.keys(moduleAccess).length) return;
    fetch(`/api/events/${id}/drive-identity`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setDriveKind(d?.identity?.kind ?? null))
      .catch(() => {});
    if (!moduleAccess.bills) return;
    fetch(`/api/events/${id}/settlement-settings`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setSettlementReady({ treasurer: !!d.treasurer, receiver: !!d.receiver?.hasAccount }))
      .catch(() => {});
  }, [id, moduleAccess]);
  // Pošta's sub-menu: own copies, automation rules, sends (2026-11-29).
  const [emailUsage, setEmailUsage] = useState<{ own: string[]; rules: { purposeKey: string; condition: string }[]; sent: Record<string, { count: number; last: string }> } | null>(null);
  useEffect(() => {
    if (tab !== "komunikace") return;
    fetch(`/api/events/${id}/email-usage`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setEmailUsage(d))
      .catch(() => {});
  }, [tab, id]);
  // The participants' settings (Účastníci, Pošta, Dokumenty tabs): the Účastníci module, or Zdraví / Pošta.
  const roster = !!(moduleAccess.participants || moduleAccess.health || moduleAccess.mail);

  const [event, setEvent] = useState<EventDetail | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [syncingCategories, setSyncingCategories] = useState(false);


  const [registrationDeadline, setRegistrationDeadline] = useState("");
  const [feeError, setFeeError] = useState<string | null>(null);
  const [feeSaving, setFeeSaving] = useState(false);

  const [mailQuestionnaireUrl, setMailQuestionnaireUrl] = useState("");


  const [lifecycleBusy, setLifecycleBusy] = useState(false);
  // Part 9: outgoing mail is signed with the sending user's own signature/name, not a
  // fixed event-wide one -- shown here so it's clear WHOSE name that will be, with a
  // link to where to change it, rather than only being discoverable by sending a test.
  const [mySignature, setMySignature] = useState<{ emailSignature: string | null; displayName: string } | null>(null);
  useEffect(() => {
    fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then(setMySignature)
      .catch(() => {});
  }, []);
  const [lifecycleError, setLifecycleError] = useState<string | null>(null);

  // Setup checklist (Part 10 §4): kept to a few objectively checkable signals rather
  // than the full 7-item list the brief sketches -- "pole účastníků nastavena" and
  // "e-mailové šablony zkontrolovány" have no clean yes/no signal in the data model,
  // so they're left out rather than faked. Each item links to the section that fixes it.
  const [documentTypeCount, setDocumentTypeCount] = useState<number | null>(null);
  useEffect(() => {
    if (!moduleAccess.mail) return;
    fetch(`/api/events/${id}/list-items?kind=document&all=false`)
      .then((r) => (r.ok ? r.json() : []))
      .then((items: unknown[]) => setDocumentTypeCount(items.length))
      .catch(() => {});
  }, [id, moduleAccess.mail]);

  async function load() {
    setLoading(true);
    const [evRes, catRes] = await Promise.all([
      fetch(`/api/events/${id}`),
      fetch(`/api/events/${id}/categories`),
    ]);
    if (evRes.ok) setEvent(await evRes.json());
    if (catRes.ok) setCategories(await catRes.json());
    setLoading(false);
  }

  useEffect(() => {
    load();
    fetch(`/api/events/${id}/modules/mine`)
      .then((r) => (r.ok ? r.json() : {}))
      .then(setModuleAccess)
      .catch(() => setModuleAccess({}));
  }, [id]);

  // A group this event doesn't have: Prodej <-> Přihlašování by the event's type, anything else -> Základní nastavení.
  useEffect(() => {
    if (!event || !Object.keys(moduleAccess).length) return;
    const publicEvent = event.kind === "public_event";
    if (tab === "prihlasovani" && publicEvent) setTab("prodej");
    else if (tab === "prodej" && !publicEvent) setTab("prihlasovani");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- event / moduleAccess load once
  }, [tab, moduleAccess, event]);

  useEffect(() => {
    if (event) {
      setMailQuestionnaireUrl(event.mailQuestionnaireUrl ?? "");
      setRegistrationDeadline(event.registrationDeadline ? event.registrationDeadline.slice(0, 10) : "");
    }
  }, [event?.id]);


  async function handleSaveFeeSettings(e: React.FormEvent) {
    e.preventDefault();
    setFeeError(null);
    setFeeSaving(true);
    const res = await fetch(`/api/events/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        registrationDeadline: registrationDeadline || null,
        mailQuestionnaireUrl: mailQuestionnaireUrl.trim() || null,
      }),
    });
    setFeeSaving(false);
    if (!res.ok) {
      setFeeError(t("feeSettings.errorSaveFailed"));
      return;
    }
    load();
  }

  function startEdit(cat: Category) {
    setEditingId(cat.id);
    setEditValue(cat.budgetAmount);
    setEditName(cat.name);
    setEditDescription(cat.description ?? "");
  }

  async function saveBudget(catId: string) {
    setError(null);
    const res = await fetch(`/api/event-categories/${catId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      // Name/description are this event's own -- a template sync won't overwrite them.
      body: JSON.stringify({ budgetAmount: editValue, name: editName, description: editDescription }),
    });
    if (!res.ok) {
      const data = await res.json();
      setError(data.error || t("eventDetail.errorSaveBudget"));
      return;
    }
    setEditingId(null);
    load();
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!newCategoryName.trim()) return;

    const res = await fetch(`/api/events/${id}/categories`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newCategoryName.trim() }),
    });

    if (!res.ok) {
      const data = await res.json();
      setError(data.error || t("eventDetail.errorAddCategory"));
      return;
    }

    setNewCategoryName("");
    load();
  }

  async function handleDeleteCategory(catId: string) {
    if (!(await confirm({ message: t("eventDetail.confirmDeleteCategory"), danger: true }))) return;
    await fetch(`/api/event-categories/${catId}`, { method: "DELETE" });
    load();
  }

  async function syncCategoriesFromTemplates() {
    setSyncingCategories(true);
    setError(null);
    const res = await fetch(`/api/events/${id}/categories/sync`, { method: "POST" });
    setSyncingCategories(false);
    if (!res.ok) {
      setError(t("eventDetail.errorSyncFailed"));
      return;
    }
    load();
  }

  async function handleClose() {
    if (!(await confirm({ message: t("eventDetail.confirmClose") }))) return;
    setLifecycleError(null);
    setLifecycleBusy(true);
    const res = await fetch(`/api/events/${id}/close`, { method: "POST" });
    setLifecycleBusy(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setLifecycleError(data.error || "lifecycleGeneric");
      return;
    }
    load();
  }

  async function handleReopen() {
    if (!(await confirm({ message: t("eventDetail.confirmReopen") }))) return;
    setLifecycleError(null);
    setLifecycleBusy(true);
    const res = await fetch(`/api/events/${id}/reopen`, { method: "POST" });
    setLifecycleBusy(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setLifecycleError(data.error || "lifecycleGeneric");
      return;
    }
    load();
  }

  if (loading) return <div className="p-8 text-[14px] text-ink-secondary">{t("common.loading")}</div>;
  if (!event) return <div className="p-8 text-[14px] text-ink-secondary">{t("eventDetail.notFound")}</div>;

  const totalBudget = categories.reduce((sum, c) => sum + parseFloat(c.budgetAmount || "0"), 0);

  const isPublicEvent = event.kind === "public_event";
  // A public event selling tickets: its e-mails and the ticket live in Pošta too (2026-12-18).
  const ticketsOn = isPublicEvent && !!moduleAccess.tickets;
  // Module packages (src/lib/module-kinds.ts): each switch brings its own tabs and checklist items.
  const on = Object.keys(moduleAccess).filter((k) => moduleAccess[k]);
  const bills = !!moduleAccess.bills;
  const registration = !isPublicEvent && !!moduleAccess.registration;
  const portal = !isPublicEvent && !!moduleAccess.portal;
  // help = Nápověda topic (src/content/help-topics.ts) linked from an unmet item.
  const checklist: { labelKey: string; done: boolean; section: string; help: string }[] = [
    // Bills: where approved bills go (Synchronizovat s Diskem), and where imported files are filed.
    ...(bills
      ? [
          { labelKey: "eventDetail.checklistDrive", done: !!event.driveExportFolderId, section: "slozky", help: "pripojeni" },
          ...(event.driveIngestFolderId ? [{ labelKey: "eventDetail.checklistProcessedFolder", done: !!event.driveProcessedFolderId, section: "slozky", help: "pripojeni" }] : []),
          { labelKey: "eventDetail.checklistCategories", done: categories.length > 0, section: "uctenky", help: "kategorie-a-rozpocty" },
          { labelKey: "eventDetail.checklistBudgets", done: totalBudget > 0, section: "uctenky", help: "kategorie-a-rozpocty" },
        ]
      : []),
    // Drive under a person's Google account, not the app's fallback account (2026-12-21); unknown = not listed.
    ...(driveKind ? [{ labelKey: "eventDetail.checklistDriveAccount", done: driveKind === "user", section: "drive", help: "pripojeni" }] : []),
    // Vyúčtování: a Pokladník, and an account people pay to (2026-12-21).
    ...(bills && settlementReady
      ? [
          { labelKey: "eventDetail.checklistTreasurer", done: settlementReady.treasurer, section: "vyuctovani", help: "osobni-uctenky" },
          { labelKey: "eventDetail.checklistSettlementAccount", done: settlementReady.receiver, section: "vyuctovani", help: "osobni-uctenky" },
        ]
      : []),
    // A mailbox only when something on the event sends e-mail.
    ...(sendsMail(on) ? [{ labelKey: "eventDetail.checklistMailbox", done: !!event.senderEmail, section: "schranka", help: "pripojeni" }] : []),
    ...(roster ? [{ labelKey: "eventDetail.checklistParticipantsFolder", done: !!event.driveParticipantsFolderId, section: "slozky", help: "pripojeni" }] : []),
    ...(moduleAccess.mail
      ? [{ labelKey: "eventDetail.checklistDocumentTypes", done: (documentTypeCount ?? 0) > 0, section: "dokumenty", help: "nastaveni-ucastnici-posta" }]
      : []),
    // Registration: what parents see and pay.
    // Veřejná akce: its own list (prices, account, mailbox, public page) -- see the Vstupenky tab.
    ...(isPublicEvent && moduleAccess.tickets
      ? [
          { labelKey: "eventDetail.checklistTicketTypes", done: !!event.priceRules, section: "druhy", help: "vstupenky" },
          { labelKey: "eventDetail.checklistRegistrationAccount", done: !!event.registrationBankAccountNumber, section: "ucet", help: "vstupenky" },
          // The ticket page: switched on and with an address -- without it nobody can buy (2026-12-18 / 12-21).
          { labelKey: "eventDetail.checklistTicketPage", done: event.publicRegistration && !!event.publicSlug, section: "stranka", help: "vstupenky" },
          // The place is on the ticket and the page (Akce since 2026-12-19).
          { labelKey: "eventDetail.checklistLocation", done: !!event.location, section: "akce", help: "vstupenky" },
        ]
      : []),
    ...(registration
      ? [
          { labelKey: "eventDetail.checklistPrice", done: event.memberPriceCzk !== null || event.nonMemberPriceCzk !== null, section: "cena", help: "prijeti-registrace" },
          { labelKey: "eventDetail.checklistRegistrationAccount", done: !!event.registrationBankAccountNumber, section: "cena", help: "prijeti-registrace" },
          { labelKey: "eventDetail.checklistLocation", done: !!event.location, section: "akce", help: "prijeti-registrace" },
        ]
      : []),
    ...(registration && event.publicRegistration ? [{ labelKey: "eventDetail.checklistPublicSlug", done: !!event.publicSlug, section: "stranka", help: "prijeti-registrace" }] : []),
    ...(registration && event.bankCheckEnabled
      ? [
          { labelKey: "eventDetail.checklistBankAccount", done: !!event.bankAccountId, section: "potvrzeni", help: "prijeti-registrace" },
          { labelKey: "eventDetail.checklistPaymentDoc", done: !!event.paymentDocTypeId, section: "potvrzeni", help: "prijeti-registrace" },
        ]
      : []),
    // Camp-only (R4-7, audit2): a ticket sale has no parents' reply deadline.
    ...(registration || portal ? [{ labelKey: "eventDetail.checklistDeadline", done: !!event.registrationDeadline, section: "termin", help: "prijeti-registrace" }] : []),
    // Portal on, but the event isn't connected to registration: parents don't see it in the portal (2026-12-21).
    ...(portal && event.kind !== "membership" ? [{ labelKey: "eventDetail.checklistConnected", done: event.registrationConnected, section: "typ", help: "prijeti-registrace" }] : []),
  ];
  const checklistDone = checklist.filter((c) => c.done).length;

  // The settings in two levels (2026-12-19): every sub-menu item with its group, its heading inside the group's
  // sub-menu ("" = none) and its content. A group shows when it has an item.
  const signup = registration || portal || !!moduleAccess.mail;
  const portalEvent = event.registrationConnected || event.kind === "membership";
  const pageAccess = isAdmin || !!moduleAccess.participants || !!moduleAccess.tickets;
  const sale: Tab = ticketsOn ? "prodej" : "prihlasovani";
  type Item = { group: Tab; heading: string; id: string; label: string; content: React.ReactNode; note?: string; tone?: "own" | "muted" };
  const item = (group: Tab, heading: string, id: string, label: string, content: React.ReactNode, extra: Partial<Item> = {}): Item => ({ group, heading, id, label, content, ...extra });
  const mailKinds = (!roster ? [] : [
                ...EMAIL_KINDS.filter((k) => !k.noTemplate && (!event || kindForEvent(k, event))).map((k) => {
                  const own = !!emailUsage?.own.includes(k.purposeKey);
                  const sent = emailUsage?.sent[logKeyOf(k.purposeKey)];
                  const rules = (emailUsage?.rules ?? []).filter((r) => r.purposeKey === k.purposeKey);
                  const usage = (
                    <UsageLine
                      parts={[
                        { label: t("emailMenu.origin"), value: k.orgOnly ? t("emailMenu.orgOnly") : own ? t("emailMenu.ownCopy") : t("emailMenu.orgTemplate") },
                        { label: t("emailMenu.usedWhere"), value: [k.launch === "elsewhere" ? t(`emailKinds.${k.id}.where`) : t(`emailMenu.launch.${k.launch}`), ...rules.map((r) => t("emailMenu.byRule", { cond: t(`automation.cond.${r.condition}`) === `automation.cond.${r.condition}` ? r.condition : t(`automation.cond.${r.condition}`) }))].join(" · ") },
                        { label: t("emailMenu.sent"), value: sent ? t("emailMenu.sentInfo", { n: String(sent.count), date: new Date(sent.last).toLocaleDateString("cs-CZ") }) : t("emailMenu.never") },
                      ]}
                    />
                  );
                  return {
                    id: k.purposeKey,
                    group: emailGroupOf(k),
                    label: t(`emailKinds.${k.id}.name`),
                    note: k.orgOnly ? t("emailMenu.noteOrg") : own ? `● ${t("emailMenu.noteOwn")}` : undefined,
                    tone: (k.orgOnly ? "muted" : own ? "own" : undefined) as "own" | "muted" | undefined,
                    content: k.orgOnly ? (
                      <div id={`tpl-${k.purposeKey}`}>
                        {usage}
                        <h3 className="mb-1 text-[15px] font-semibold text-ink">{t(`emailKinds.${k.id}.name`)}</h3>
                        <p className="text-[13px] text-ink-secondary">
                          {t("emailKinds.orgOnlyHint")}{" "}
                          <a href={templateEditHref(id, k)} className="text-ember hover:underline">{t("emailKinds.editInOrg")}</a>
                        </p>
                      </div>
                    ) : kindAllowed(k, moduleAccess) ? (
                      <div id={`tpl-${k.purposeKey}`}>
                        {usage}
                        <EmailTemplateAdmin scope="event" eventId={id} purposeKey={k.purposeKey} label={t(`emailKinds.${k.id}.name`)} bodyOnly={k.bodyOnly} />
                      </div>
                    ) : (
                      <div id={`tpl-${k.purposeKey}`}>
                        <h3 className="mb-1 text-[15px] font-semibold text-ink">{t(`emailKinds.${k.id}.name`)}</h3>
                        <p className="text-[13px] text-ink-secondary">{t(`emailKinds.needs.${k.module}`)}</p>
                      </div>
                    ),
                  };
                }),
  ]).map((k) => ({ ...k, heading: k.group, group: "komunikace" as Tab }) as Item);
  const items: Item[] = [
    // 1 · Základní nastavení
    item("zaklad", "", "akce", t("eventSettings.tabAkce"), (
      <div className="grid gap-6 2xl:grid-cols-2">
        {isAdmin && <EventBasicsForm event={event} onSaved={load} t={t} />}
        {isAdmin && event.kind === "event" && (registration || portal) && <MembershipYearCard event={event} onSaved={load} t={t} />}
        {isSuperAdmin && <EventCostCard eventId={id} t={t} />}
        {!isAdmin && <p className="rounded-lg bg-paper-2 px-3 py-2 text-[13px] text-ink-secondary">{t("eventSettings.adminManaged")}</p>}
      </div>
    )),
    ...(isAdmin ? [item("zaklad", "", "moduly", t("eventSettings.tabModules"), <ModulesTab eventId={id} t={t} />), item("zaklad", "", "pristup", t("eventSettings.tabAccess"), <AccessTab eventId={id} kind={event.kind} t={t} />)] : []),
    // Closing / reopening the event: organization admins (audit 2026-11-05 P1); own item since 2026-12-21.
    ...(isAdmin
      ? [item("zaklad", "", "uzavrit", t(event.status === "active" ? "eventSettings.closeMenu" : "eventSettings.reopenMenu"), (
          <div className="flex max-w-xl flex-col gap-3">
            <p className="text-[13px] text-ink-secondary">{t(event.status === "active" ? "eventSettings.closeHint" : "eventSettings.reopenHint")}</p>
            <div>
        {event.status === "active" ? (
          <button
            onClick={handleClose}
            disabled={lifecycleBusy}
            className="rounded-lg border border-red-300 bg-paper-2 px-3 py-1.5 text-[13px] text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            {t("eventDetail.closeButton")}
          </button>
        ) : (
          <button
            onClick={handleReopen}
            disabled={lifecycleBusy}
            className="rounded-lg border border-pine/40 bg-paper-2 px-3 py-1.5 text-[13px] text-pine hover:bg-pine-bg disabled:opacity-50"
          >
            {t("eventDetail.reopenButton")}
          </button>
        )}
        {lifecycleError && <p className="mt-1.5 text-[13px] text-red-600">{t(`eventDetail.error.${lifecycleError}`)}</p>}
      </div>
          </div>
        ))]
      : []),

    // 2 · Přihlašování (camp, členství)
    ...(isAdmin && !isPublicEvent && portal ? [item("prihlasovani", "prihlasky", "typ", t("eventSettings.signupSetup"), <RegistrationSettings key={event.id} eventId={id} event={event} onSaved={load} t={t} part="setup" />)] : []),
    ...(isAdmin && !isPublicEvent && signup
      ? [item("prihlasovani", "prihlasky", "termin", t("eventSettings.signupDeadline"), (
          <div>
                <h3 className="mb-3 text-[15px] font-semibold text-ink">{t("eventDetail.registrationInfoTitle")}</h3>
                {feeError && <p className="mb-3 text-[13px] text-red-600">{feeError}</p>}
                <form onSubmit={handleSaveFeeSettings} className="flex max-w-md flex-col gap-2">
                  <label className="text-[13px] text-ink-secondary">
                    {t("eventDetail.registrationDeadlineLabel")}
                    <input
                      type="date"
                      value={registrationDeadline}
                      onChange={(e) => setRegistrationDeadline(e.target.value)}
                      className={inputClass + " mt-1"}
                    />
                  </label>
                  <label className="text-[13px] text-ink-secondary">
                    {t("mailTab.questionnaireTitle")}
                    <input
                      type="url"
                      placeholder={t("mailTab.questionnaireUrlLabel")}
                      value={mailQuestionnaireUrl}
                      onChange={(e) => setMailQuestionnaireUrl(e.target.value)}
                      className={inputClass + " mt-1"}
                    />
                    <span className="mt-1 block text-[11.5px]">{t("mailTab.questionnaireHint")}</span>
                  </label>
                  <div className="mt-1 flex justify-end">
                    <button type="submit" disabled={feeSaving} className={btnPrimary}>
                      {t("common.save")}
                    </button>
                  </div>
                </form>
          </div>
        ))]
      : []),
    ...(isAdmin && !isPublicEvent && portal
      ? portalEvent
        ? [item("prihlasovani", "portal", "nabidka", t("eventSettings.portalOffer"), <PortalSettings eventId={id} event={event} onSaved={load} t={t} />), item("prihlasovani", "portal", "karta", t("portalCard.title"), <PortalCardLayout eventId={id} t={t} />)]
        : [item("prihlasovani", "portal", "nabidka", t("eventSettings.portalOffer"), <p className="text-[13px] text-ink-secondary">{t("portalTab.notConnected")}</p>)]
      : []),

    // 2 · Prodej (vstupenky)
    ...(ticketsOn
      ? [
          item("prodej", "vstupenky", "druhy", t("ticketSettings.typesMenu"), <TicketSettings eventId={id} isAdmin={isAdmin} t={t} part="types" />),
          item("prodej", "vstupenky", "stoly", t("ticketTables.menu"), <TicketSettings eventId={id} isAdmin={isAdmin} t={t} part="tables" />),
          item("prodej", "vstupenky", "limity", t("ticketSettings.limitsTitle"), <TicketSettings eventId={id} isAdmin={isAdmin} t={t} part="limits" />),
          item("prodej", "vstupenky", "otazky", t("ticketSettings.questionsTitle"), <TicketSettings eventId={id} isAdmin={isAdmin} t={t} part="questions" />),
          item("prodej", "portal", "nabidka", t("eventSettings.portalTicketsOffer"), <TicketSettings eventId={id} isAdmin={isAdmin} t={t} part="portal" />),
        ]
      : []),
    // Veřejná stránka (both)
    ...((registration || ticketsOn) && pageAccess
      ? [
          item(sale, "verejna", "stranka", t("publicPage.menuPage"), event.registrationConnected || event.kind === "membership" || isPublicEvent ? <PublicRegistrationSettings eventId={id} event={event} onSaved={load} t={t} /> : <p className="text-[13px] text-ink-secondary">{t("publicTab.notConnected")}</p>),
          // This event's own look of its page, over the organization's (Organizace -> Vzhled).
          item(sale, "verejna", "vzhled", t("publicPage.menuLook"), <AppearanceEditor eventId={id} tickets={isPublicEvent} />),
          item(sale, "verejna", "texty", t("publicPage.menuTexts"), isPublicEvent ? <TicketSettings eventId={id} isAdmin={isAdmin} t={t} part="texts" /> : <PublicTextsEditor eventId={id} />),
        ]
      : []),

    // 3 · Účastníci
    ...(roster
      ? [
          // Pole akce: with Pole on, a summary + links there; the old editor only without it.
          item("ucastnici", "", "pole", t("eventSettings.tabEventFields"), isAdmin && features.includes("fields_manager") ? <EventFieldsSummary eventId={id} t={t} /> : <ParticipantFieldAdmin scope="event" eventId={id} label={t("eventSettings.tabParticipants")} />),
          item("ucastnici", "", "dokumenty", t("eventSettings.tabDocuments"), <ListTemplateAdmin kind="document" scope="event" eventId={id} label={t("eventSettings.tabDocuments")} />),
        ]
      : []),
    ...(moduleAccess.health
      ? [
          item("ucastnici", "zdravi", "poznamky", t("healthNotes.title"), (
            <div className="flex flex-col gap-4">
              <HealthNotesSettings eventId={id} />
              <a href={`/events/${id}/health/send-summaries`} className="text-[13px] text-ember hover:underline">{t("bulkSendSummaries.entryPoint")}</a>
            </div>
          )),
          item("ucastnici", "zdravi", "leky", t("medsSettings.title"), <MedsPageSettingsCard eventId={id} />),
          item("ucastnici", "zdravi", "katalog", t("healthTemplatesPage.tabMeds"), <ListTemplateAdmin kind="med" scope="event" eventId={id} label={t("healthTemplatesPage.tabMeds")} />),
          item("ucastnici", "zdravi", "casy", t("eventHealthTab.slotsLabel"), <ListTemplateAdmin kind="slot" scope="event" eventId={id} label={t("eventHealthTab.slotsLabel")} />),
          item("ucastnici", "zdravi", "situace", t("healthTemplatesPage.tabSituations"), <ListTemplateAdmin kind="situation" scope="event" eventId={id} label={t("healthTemplatesPage.tabSituations")} />),
        ]
      : []),

    // 4 · Platby
    ...(registration && !isPublicEvent
      ? (["price", "vs", "qr", "confirm", "special"] as const).map((p) => item("platby", "", p === "price" ? "cena" : p === "vs" ? "vs" : p === "qr" ? "qr" : p === "confirm" ? "potvrzeni" : "zvlastni", t(`paymentSettings.menu.${p}`), <PaymentSettings key={event.id} eventId={id} event={event} isAdmin={isAdmin} onSaved={load} t={t} part={p} />))
      : []),
    ...(ticketsOn
      ? [
          item("platby", "", "ucet", t("ticketSettings.accountMenu"), <TicketSettings eventId={id} isAdmin={isAdmin} t={t} part="account" />),
          item("platby", "", "nezaplacene", t("ticketSettings.unpaidTitle"), <TicketSettings eventId={id} isAdmin={isAdmin} t={t} part="unpaid" />),
        ]
      : []),

    // 5 · Komunikace (Pošta): one template at a time; the editors are unchanged (attachments, CC, text versions).
    ...(ticketsOn
      ? [
          ...([
            [TICKET_ORDER_PURPOSE_KEY, "tplOrder"],
            [TICKET_REMINDER_PURPOSE_KEY, "tplReminder"],
            [TICKET_SEND_PURPOSE_KEY, "tplSend"],
            [TICKET_CANCEL_PURPOSE_KEY, "tplCancel"],
            [TICKET_TABLE_PURPOSE_KEY, "tplTable"],
          ] as const).map(([key, label]) =>
            item("komunikace", "tickets", key, t(`ticketSettings.${label}Short`), <EmailTemplateAdmin scope="event" eventId={id} purposeKey={key} label={t(`ticketSettings.${label}`)} />, {
              note: emailUsage?.own.includes(key) ? `● ${t("emailMenu.noteOwn")}` : undefined,
              tone: emailUsage?.own.includes(key) ? "own" : undefined,
            })
          ),
          item("komunikace", "tickets", "vstupenka", t("ticketSettings.tplTicketShort"), <TicketSettings eventId={id} isAdmin={isAdmin} t={t} part="ticket" />),
          item("komunikace", "tickets", "kopie", t("ticketSettings.copyTitle"), <TicketSettings eventId={id} isAdmin={isAdmin} t={t} part="copy" />),
        ]
      : []),
    ...(roster
      ? [
          item("komunikace", "auto", "automatizace", t("automation.rulesTitle"), <AutomationSettings eventId={id} t={t} part="rules" />, { note: emailUsage ? String(emailUsage.rules.length || "") : undefined }),
          item("komunikace", "auto", "kopie-pole", t("automation.ccMenu"), <AutomationSettings eventId={id} t={t} part="cc" />),
          ...(portalEvent ? [item("komunikace", "auto", "pripominka", t("inviteReminder.menu"), <AutomationSettings eventId={id} t={t} part="invite" />)] : []),
        ]
      : []),
    ...mailKinds,
    ...(roster ? [item("komunikace", "custom", "vlastni", t("emailMenu.custom"), <CustomEmailTemplates scope="event" eventId={id} />)] : []),
    // Schránka: the sending mailbox for every event that sends, with the Mail module's label + sync.
    ...(roster || ticketsOn
      ? [item("komunikace", "mailbox", "schranka", t("emailMenu.mailbox"), (
                    <div className="flex flex-col gap-6">
              {mailConnect === "connected" && (
                <p className="rounded-lg bg-green-50 px-3 py-2 text-[13px] text-green-700">
                  {t("senderEmailField.connectSuccessBanner")}
                </p>
              )}
              {mailConnect === "error" && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700">
                  {t("senderEmailField.connectErrorBanner")}
                </p>
              )}
              {(roster || moduleAccess.tickets) && (
                <>
                  <SenderEmailField eventId={id} purpose={moduleAccess.mail ? "mail" : "health"} />
                  {mySignature && (
                    <p className="text-[12px] text-ink-secondary">
                      {t("eventDetail.signedAsLabel", { name: mySignature.emailSignature || mySignature.displayName })}{" "}
                      <a href="/settings" className="text-ember hover:underline">
                        {t("eventDetail.signedAsChangeLink")}
                      </a>
                    </p>
                  )}
                </>
              )}
                      {moduleAccess.mail && (
                        <>
                          <MailDoneLabelSettings eventId={id} event={event} t={t} />
                            <MailSyncSettings eventId={id} event={event} onSynced={load} t={t} />
                            <div>
                              <a href={`/events/${id}/mail`} className="text-[13px] text-ember hover:underline">
                                {t("mailTab.openInboxLink")}
                              </a>
                            </div>
                        </>
                      )}
                    </div>
        ))]
      : []),

    // 6 · Provoz
    ...(ticketsOn ? [item("provoz", "", "vchod", t("eventSettings.tabDoor"), <TicketSettings eventId={id} isAdmin={isAdmin} t={t} part="door" />)] : []),
    ...(moduleAccess.planning
      ? [
          item("provoz", "planovani", "plan", t("planSettings.menu"), (
            <div className="flex flex-col gap-4">
              <PlanningEventSettings eventId={id} />
              <div className="flex gap-4">
                <a href={`/events/${id}/planning/activities`} className="text-[13px] text-ember hover:underline">{t("planActivities.title")}</a>
                <a href={`/events/${id}/planning`} className="text-[13px] text-ember hover:underline">{t("nav.planning")}</a>
              </div>
            </div>
          )),
          item("provoz", "planovani", "kat1", t("planLists.primaryCategoriesLabel"), <ListTemplateAdmin kind="plan_category" scope="event" eventId={id} categoryGroup="primary" label={t("planLists.primaryCategoriesLabel")} />),
          item("provoz", "planovani", "kat2", t("planLists.secondaryCategoriesLabel"), <ListTemplateAdmin kind="plan_category" scope="event" eventId={id} categoryGroup="secondary" label={t("planLists.secondaryCategoriesLabel")} />),
          item("provoz", "planovani", "mista", t("planLists.locationsLabel"), <ListTemplateAdmin kind="plan_location" scope="event" eventId={id} label={t("planLists.locationsLabel")} />),
          item("provoz", "planovani", "vedouci", t("planLists.leadersLabel"), <ListTemplateAdmin kind="plan_leader" scope="event" eventId={id} label={t("planLists.leadersLabel")} />),
          item("provoz", "planovani", "dny", t("planLists.dayTemplatesLabel"), <ListTemplateAdmin kind="plan_day_template" scope="event" eventId={id} label={t("planLists.dayTemplatesLabel")} />),
        ]
      : []),
    ...(moduleAccess.kitchen ? [item("provoz", "", "kuchyne", t("kitchen.navSection"), <KitchenSettings eventId={id} />)] : []),

    // 7 · Peníze a rozpočty
    ...(bills
      ? [item("penize", "", "rozpocty", t("eventSettings.tabBudgets"), (
          <div>
              {error && <p className="mb-4 text-[14px] text-red-600">{error}</p>}

              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[16px] font-semibold text-ink">{t("eventDetail.categoriesTitle")}</h2>
                <button
                  onClick={syncCategoriesFromTemplates}
                  disabled={syncingCategories}
                  className="text-[13px] text-ink-secondary hover:text-ink disabled:opacity-50"
                >
                  {syncingCategories ? t("common.loading") : t("eventDetail.syncFromTemplates")}
                </button>
              </div>

              <div className="mb-6 overflow-x-auto">
                <table className="w-full min-w-[420px] border-collapse">
                  <thead>
                    <tr className="border-b border-mist text-left">
                      <th className="p-2 text-[12px] font-medium text-ink-secondary">{t("eventDetail.colCategory")}</th>
                      <th className="p-2 text-[12px] font-medium text-ink-secondary">{t("eventDetail.colBudget")}</th>
                      <th className="p-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((cat) => (
                      <tr key={cat.id} className="border-b border-mist/60">
                        <td className="p-2 text-[14px] text-ink">
                          {editingId === cat.id ? (
                            <div className="flex flex-col gap-1">
                              <input
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                placeholder={t("common.name")}
                                className="rounded-lg border border-mist bg-paper-2 px-2 py-1 text-[14px] text-ink focus:outline-none focus:ring-1 focus:ring-ember"
                              />
                              <textarea
                                value={editDescription}
                                onChange={(e) => setEditDescription(e.target.value)}
                                placeholder={t("eventDetail.categoryDescriptionPlaceholder")}
                                rows={2}
                                className="rounded-lg border border-mist bg-paper-2 px-2 py-1 text-[12px] text-ink focus:outline-none focus:ring-1 focus:ring-ember"
                              />
                            </div>
                          ) : (
                            <>
                              <div>{cat.name}</div>
                              {cat.description && <div className="text-[12px] text-ink-secondary">{cat.description}</div>}
                            </>
                          )}
                        </td>
                        <td className="p-2 text-[14px] text-ink">
                          {editingId === cat.id ? (
                            <input
                              type="number"
                              value={editValue}
                              onChange={(e) => setEditValue(e.target.value)}
                              className="w-24 rounded-lg border border-mist bg-paper-2 px-2 py-1 text-[14px] text-ink focus:outline-none focus:ring-1 focus:ring-ember"
                            />
                          ) : (
                            <span>{parseFloat(cat.budgetAmount).toLocaleString("cs-CZ")}</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap p-2">
                          {editingId === cat.id ? (
                            <>
                              <button onClick={() => saveBudget(cat.id)} disabled={!editName.trim()} className="mr-3 text-[13px] text-pine hover:underline disabled:opacity-50">
                                {t("common.save")}
                              </button>
                              <button onClick={() => setEditingId(null)} className="text-[13px] text-ink-secondary hover:underline">
                                {t("common.cancel")}
                              </button>
                            </>
                          ) : (
                            <>
                              <button onClick={() => startEdit(cat)} className="mr-3 text-[13px] text-ember hover:underline">
                                {t("common.edit")}
                              </button>
                              <button onClick={() => handleDeleteCategory(cat.id)} className="text-[13px] text-red-600 hover:underline">
                                {t("common.delete")}
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td className="p-2 text-[14px] font-semibold text-ink">{t("eventDetail.total")}</td>
                      <td className="p-2 text-[14px] font-semibold text-ink">{totalBudget.toLocaleString("cs-CZ")} Kč</td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <form onSubmit={handleAddCategory} className="mb-8 flex gap-2">
                <input
                  type="text"
                  placeholder={t("eventDetail.newCategoryPlaceholder")}
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  className="flex-1 rounded-lg border border-mist bg-paper-2 px-3 py-2 text-[14px] text-ink focus:outline-none focus:ring-1 focus:ring-ember"
                />
                <button type="submit" className={btnPrimary}>
                  {t("eventDetail.addCategory")}
                </button>
              </form>
          </div>
        ))]
      : []),
    // Osobní účtenky a platby (Vyúčtování): the Pokladník, where people pay, Fio, the texts with the links.
    ...(moduleAccess.bills ? [item("penize", "", "vyuctovani", t("settlementLinks.settingsTab"), <SettlementSettings eventId={id} t={t} />)] : []),

    // 8 · Propojení
    item("propojeni", "", "drive", t("driveSettings.title"), <DriveSettingsTab eventId={id} event={event} driveConnect={driveConnect} onSaved={load} readOnly={!isAdmin} part="account" />),
    item("propojeni", "", "slozky", t("driveSettings.foldersTitle"), <DriveSettingsTab eventId={id} event={event} driveConnect={driveConnect} onSaved={load} readOnly={!isAdmin} part="folders" />),
    ...(bills ? [item("propojeni", "", "manifest", t("driveSettings.manifestTitle"), <DriveSettingsTab eventId={id} event={event} driveConnect={driveConnect} onSaved={load} readOnly={!isAdmin} part="manifest" />)] : []),
    // Google Sheets kept up to date from the app (2026-11-27, src/lib/sheet-export.ts).
    ...(isAdmin ? [item("propojeni", "", "exporty", t("sheetExports.title"), <SheetExportsSettings eventId={id} t={t} />)] : []),
  ];
  // The main menu: the groups this event has, with an icon and the help topic.
  const GROUP_META: Record<Tab, { icon: React.ComponentType<{ className?: string }>; help?: string }> = {
    zaklad: { icon: Settings2, help: "uvod" },
    prihlasovani: { icon: ClipboardList, help: "prijeti-registrace" },
    prodej: { icon: Ticket, help: "vstupenky" },
    ucastnici: { icon: Users, help: "nastaveni-ucastnici-posta" },
    platby: { icon: CreditCard, help: "prijeti-registrace" },
    komunikace: { icon: Mail, help: "nastaveni-ucastnici-posta" },
    provoz: { icon: Wrench },
    penize: { icon: Wallet, help: "kategorie-a-rozpocty" },
    propojeni: { icon: Link2, help: "pripojeni" },
  };
  const groups = GROUPS.filter((g) => items.some((i) => i.group === g));
  const current: Tab = groups.includes(tab) ? tab : "zaklad";
  const currentHelp = GROUP_META[current].help;
  // Headings inside a group's sub-menu, in this order; "" = items without a heading (first).
  const HEADINGS: Record<string, string> = {
    "": "", prihlasky: t("eventSettings.tabSignup"), portal: t("eventSettings.tabPortal"), verejna: t("eventSettings.tabPublicPage"), vstupenky: t("eventSettings.tabTickets"),
    zdravi: t("eventSettings.tabHealth"), tickets: t("emailMenu.groupTickets"), auto: t("emailMenu.groupAuto"),
    ...Object.fromEntries(EMAIL_GROUP_ORDER.map((g) => [g, t(`emailMenu.group.${g}`)])),
    custom: t("emailMenu.groupCustom"), mailbox: t("emailMenu.groupMailbox"), planovani: t("eventSettings.tabPlanning"),
  };
  const groupItems = items.filter((i) => i.group === current);
  const headings = [...new Set(groupItems.map((i) => i.heading))].sort((a, b) => Object.keys(HEADINGS).indexOf(a) - Object.keys(HEADINGS).indexOf(b));

  return (
    <div className="w-full p-4 md:p-8">
      <a href="/events" className="text-[13px] text-ink-secondary hover:text-ink">
        ← {t("eventDetail.back")}
      </a>

      <h1 className="mb-1 mt-2 text-[22px] font-semibold text-ink">
        {event.name}
        {event.isTest && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[12px] font-semibold text-amber-800">{t("testEvent.badge")}</span>}
      </h1>
      <p className="mb-3 text-[14px] text-ink-secondary">
        {new Date(event.startDate).toLocaleDateString("cs-CZ")} –{" "}
        {new Date(event.endDate).toLocaleDateString("cs-CZ")} ·{" "}
        {event.status === "active" ? t("common.statusActive") : t("common.statusClosed")}
        {event.status === "closed" && event.closedAt && (
          <> · {t("eventDetail.closedAtLabel", { date: new Date(event.closedAt).toLocaleDateString("cs-CZ") })}</>
        )}
      </p>



      <div className="mb-6 rounded-lg border border-mist bg-paper-2 p-3">
        <p className="mb-2 text-[13px] font-medium text-ink">
          {t("eventDetail.checklistTitle", { done: String(checklistDone), total: String(checklist.length) })}
        </p>
        {/* U1 (audit 2026-11-05): done = ticked and quiet; to do = an empty circle and the task, a link to its tab. */}
        <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {checklist.map((item) => (
            <li key={item.labelKey} className="flex items-center gap-1.5 text-[13px]">
              <span aria-hidden="true" className={item.done ? "text-pine" : "text-ink-secondary"}>
                {item.done ? "✓" : "○"}
              </span>
              <button type="button" onClick={() => go(item.section)} className={item.done ? "text-left text-ink-secondary hover:underline" : "text-left text-ink hover:text-ember hover:underline"}>
                {item.done ? t(item.labelKey) : t(`${item.labelKey}Task`)}
                <span className="sr-only"> – {t(item.done ? "eventDetail.checklistDone" : "eventDetail.checklistTodo")}</span>
              </button>
              {!item.done && <HelpLink slug={item.help} />}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-col gap-6 md:flex-row">
        {/* Narrow screens: a select instead of the vertical list (Part 5: "works on
            narrow screens as a select"). */}
        <select value={current} onChange={(e) => go(e.target.value)} aria-label={t("eventSettings.menuLabel")} className={inputClass + " md:hidden"}>
          {groups.map((g) => (
            <option key={g} value={g}>
              {t(`eventSettings.group.${g}`)}
            </option>
          ))}
        </select>
        {currentHelp && (
          <Link href={`/napoveda#${currentHelp}`} className="-mt-4 self-end text-[12px] text-ember hover:underline md:hidden">
            {t("help.link")}
          </Link>
        )}
        {/* The main level: the groups -- bigger, with an icon, clearly not a sub-menu item. */}
        <nav aria-label={t("eventSettings.menuLabel")} className="hidden w-56 shrink-0 flex-col gap-1 self-start md:sticky md:top-4 md:flex">
          {groups.map((g) => {
            const Icon = GROUP_META[g].icon;
            const on = current === g;
            return (
              <div key={g} className={"flex items-center rounded-xl pr-2 " + (on ? "bg-ink text-white" : "text-ink hover:bg-paper-2")}>
                <button onClick={() => go(g)} aria-current={on ? "page" : undefined} className="flex flex-1 items-center gap-2.5 px-3 py-2.5 text-left text-[14px] font-semibold">
                  <Icon className={"h-4 w-4 shrink-0 " + (on ? "text-white" : "text-ink-secondary")} />
                  {t(`eventSettings.group.${g}`)}
                </button>
                {GROUP_META[g].help && !on && <HelpLink slug={GROUP_META[g].help!} />}
              </div>
            );
          })}
        </nav>

        <div className="min-w-0 flex-1">
          <h2 className="mb-3 text-[18px] font-semibold text-ink">{t(`eventSettings.group.${current}`)}</h2>
          <TemplateMenu
            key={current}
            groups={headings.map((h) => ({ id: h, label: HEADINGS[h] ?? h }))}
            items={groupItems.map((i) => ({ id: i.id, group: i.heading, label: i.label, note: i.note, tone: i.tone, content: i.content }))}
          />
        </div>
      </div>
    </div>
  );
}

// Gmail label that "done" e-mails are moved to (out of the inbox). Moving an
// e-mail creates it if missing; the check/create buttons just make that visible.
function MailDoneLabelSettings({
  eventId,
  event,
  t,
}: {
  eventId: string;
  event: EventDetail | null;
  t: (key: string, vars?: Record<string, string>) => string;
}) {
  const [name, setName] = useState(event?.mailDoneLabelName ?? "");
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; ok: boolean } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    const res = await fetch(`/api/events/${eventId}/mail/sync-settings`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mailDoneLabelName: name }),
    });
    setSaving(false);
    if (res.ok) await check(false);
    else setStatus({ text: t("mailTab.syncSettingsErrorSaveFailed"), ok: false });
  }

  async function check(create: boolean) {
    setBusy(true);
    const res = await fetch(`/api/events/${eventId}/mail/done-label`, { method: create ? "POST" : "GET" });
    const d = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok || !d) {
      setStatus({ text: t(`mailTab.doneLabel.error.${d?.error ?? "gmail_failed"}`), ok: false });
      return;
    }
    const key = d.created ? "created" : d.exists ? "exists" : "missing";
    setStatus({ text: t(`mailTab.doneLabel.${key}`, { name: d.name, mailbox: d.mailbox }), ok: d.exists });
  }

  if (!event) return null;
  return (
    <div>
      <h3 className="mb-1 text-[15px] font-semibold text-ink">{t("mailTab.doneLabel.title")}</h3>
      <p className="mb-2 text-[12px] text-ink-secondary">{t("mailTab.doneLabel.hint")}</p>
      <form onSubmit={save} className="flex max-w-xl flex-wrap items-center gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="MailHelperDone"
          className="min-w-[220px] flex-1 rounded-lg border border-mist bg-paper-2 px-3 py-2 text-[14px] text-ink focus:outline-none focus:ring-1 focus:ring-ember"
        />
        <button type="submit" disabled={saving} className="rounded-lg bg-ember px-4 py-2 text-[14px] font-medium text-white hover:bg-ember-hover disabled:opacity-50">
          {saving ? t("common.loading") : t("common.save")}
        </button>
        <button type="button" onClick={() => check(false)} disabled={busy} className="rounded-lg border border-mist bg-paper-2 px-3 py-2 text-[13px] text-ink hover:bg-mist disabled:opacity-50">
          {t("mailTab.doneLabel.check")}
        </button>
      </form>
      {status && (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[13px]">
          <span className={status.ok ? "text-pine" : "text-amber-700"}>{status.text}</span>
          {!status.ok && (
            <button type="button" onClick={() => check(true)} disabled={busy} className="rounded-lg border border-mist bg-paper-2 px-3 py-1.5 text-[13px] text-ink hover:bg-mist disabled:opacity-50">
              {t("mailTab.doneLabel.create")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function MailSyncSettings({
  eventId,
  event,
  onSynced,
  t,
}: {
  eventId: string;
  event: EventDetail | null;
  onSynced: () => void;
  t: (key: string, vars?: Record<string, string>) => string;
}) {
  const [syncingDrive, setSyncingDrive] = useState(false);
  const [syncingSheets, setSyncingSheets] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(field: "driveDocSyncEnabled" | "statusExportEnabled", enabled: boolean) {
    setError(null);
    const res = await fetch(`/api/events/${eventId}/mail/sync-settings`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [field]: enabled }),
    });
    if (!res.ok) {
      setError(t("mailTab.syncSettingsErrorSaveFailed"));
      return;
    }
    onSynced();
  }

  async function syncNow(kind: "drive" | "sheets") {
    setError(null);
    if (kind === "drive") setSyncingDrive(true);
    else setSyncingSheets(true);
    const res = await fetch(`/api/events/${eventId}/mail/${kind}-sync`, { method: "POST" });
    if (kind === "drive") setSyncingDrive(false);
    else setSyncingSheets(false);
    if (!res.ok) {
      setError(t("mailTab.syncNowFailed"));
      return;
    }
    onSynced();
  }

  if (!event) return null;

  return (
    <div>
      <h3 className="mb-1 text-[15px] font-semibold text-ink">{t("mailTab.syncSettingsTitle")}</h3>
      <p className="mb-3 text-[13px] text-amber-600">{t("mailTab.syncOneWayWarning")}</p>
      {error && <p className="mb-3 text-[13px] text-red-600">{error}</p>}

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[14px] text-ink">
          <input
            type="checkbox"
            checked={event.driveDocSyncEnabled}
            onChange={(e) => toggle("driveDocSyncEnabled", e.target.checked)}
          />
          {t("mailTab.driveSyncEnabledLabel")}
        </label>
        <button
          onClick={() => syncNow("drive")}
          disabled={syncingDrive || !event.driveDocSyncEnabled}
          className="rounded-lg border border-mist bg-paper-2 px-3 py-1.5 text-[13px] text-ink hover:bg-mist disabled:opacity-50"
        >
          {syncingDrive ? t("common.loading") : t("mailTab.syncNowButton")}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[14px] text-ink">
          <input
            type="checkbox"
            checked={event.statusExportEnabled}
            onChange={(e) => toggle("statusExportEnabled", e.target.checked)}
          />
          {t("mailTab.statusExportEnabledLabel")}
        </label>
        <button
          onClick={() => syncNow("sheets")}
          disabled={syncingSheets || !event.statusExportEnabled}
          className="rounded-lg border border-mist bg-paper-2 px-3 py-1.5 text-[13px] text-ink hover:bg-mist disabled:opacity-50"
        >
          {syncingSheets ? t("common.loading") : t("mailTab.syncNowButton")}
        </button>
        {event.statusExportSheetId && (
          <a
            href={`https://docs.google.com/spreadsheets/d/${event.statusExportSheetId}`}
            target="_blank"
            rel="noreferrer"
            className="text-[13px] text-ember hover:underline"
          >
            {t("mailTab.openSheetLink")}
          </a>
        )}
      </div>
      {event.statusExportLastSyncedAt && (
        <p className="mt-2 text-[12px] text-ink-secondary">
          {t("mailTab.lastSyncedAt", { date: new Date(event.statusExportLastSyncedAt).toLocaleString("cs-CZ") })}
        </p>
      )}
    </div>
  );
}

// Registration & membership (docs/registration-membership.md): event type,
// membership year, and the "connected" switch. All off = the event works as before.
// part (2026-12-19): "setup" = the registration setup (Přihlášky), "portal" = the portal offer + card (Portál rodičů).
function RegistrationSettings({
  eventId,
  event,
  onSaved,
  t,
  part,
}: {
  eventId: string;
  event: EventDetail;
  onSaved: () => void;
  t: (key: string, vars?: Record<string, string>) => string;
  part: "setup" | "portal";
}) {
  const [kind, setKind] = useState(event.kind);
  const [year, setYear] = useState(event.membershipYear != null ? String(event.membershipYear) : String(new Date(event.startDate).getUTCFullYear() + 1));
  const [connected, setConnected] = useState(event.registrationConnected);
  // Slice 8 #3: link everyone (creating people) or only people already in Lidé.
  const [linkMode, setLinkMode] = useState(event.peopleLinkMode);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const membershipYear = kind === "membership" ? Number(year) : null;
    if (kind === "membership" && !(Number.isInteger(membershipYear) && membershipYear! >= 2000 && membershipYear! <= 2100)) {
      setError(t("registrationSettings.badYear"));
      return;
    }
    setSaving(true);
    const res = await fetch(`/api/events/${eventId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, membershipYear, registrationConnected: connected, ...(linkMode !== event.peopleLinkMode && { peopleLinkMode: linkMode }) }),
    });
    setSaving(false);
    if (!res.ok) {
      setError(t("registrationSettings.saveFailed"));
      return;
    }
    onSaved();
  }

  return (
    <div className="flex flex-col gap-6">
      {part === "setup" && (
      <div>
      <h3 className="mb-1 text-[15px] font-semibold text-ink">{t("registrationSettings.title")}</h3>
      <p className="mb-3 max-w-md text-[12.5px] text-ink-secondary">{t("registrationSettings.hint")}</p>
      {error && <p className="mb-3 text-[13px] text-red-600">{error}</p>}
      <form onSubmit={save} className="flex max-w-md flex-col gap-3">
        {kind === "membership" ? (
          <p className="text-[12.5px] text-ink-secondary">{t("registrationSettings.membershipPeople")}</p>
        ) : (<>
        <label className="flex items-center gap-2 text-[14px] text-ink">
          <input type="checkbox" checked={connected} onChange={(e) => setConnected(e.target.checked)} className="h-4 w-4 accent-ember" />
          {t("registrationSettings.connected")}
        </label>
        <span className="-mt-2 text-[11.5px] text-ink-secondary">{t("registrationSettings.connectedHint")}</span>
        {connected && (
          <fieldset className="-mt-1 flex flex-col gap-1 pl-6 text-[13px] text-ink">
            <legend className="mb-1 text-[12.5px] text-ink-secondary">{t("registrationSettings.linkMode")}</legend>
            {(["all", "existing"] as const).map((m) => (
              <label key={m} className="flex items-start gap-2">
                <input type="radio" name="peopleLinkMode" checked={linkMode === m} onChange={() => setLinkMode(m)} className="mt-0.5 accent-ember" />
                <span>
                  {t(`registrationSettings.linkMode.${m}`)}
                  <span className="block text-[11.5px] text-ink-secondary">{t(`registrationSettings.linkModeHint.${m}`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        </>)}
        <label className="text-[13px] text-ink-secondary">
          {t("registrationSettings.kind")}
          <select value={kind} onChange={(e) => setKind(e.target.value as EventDetail["kind"])} className={inputClass + " mt-1"}>
            <option value="event">{t("registrationSettings.kindEvent")}</option>
            <option value="membership">{t("registrationSettings.kindMembership")}</option>
          </select>
        </label>
        {kind === "membership" && (
          <label className="text-[13px] text-ink-secondary">
            {t("registrationSettings.year")}
            <input type="number" value={year} onChange={(e) => setYear(e.target.value)} className={inputClass + " mt-1"} />
            <span className="mt-1 block text-[11.5px]">{t("registrationSettings.yearHint")}</span>
          </label>
        )}
        <div className="flex justify-end">
          <button type="submit" disabled={saving} className={btnPrimary}>
            {t("common.save")}
          </button>
        </div>
      </form>
      {event.kind !== "membership" && (
        <PeopleUnlink eventId={eventId} unlinked={event.peopleUnlinked} onDone={() => { setConnected(false); onSaved(); }} t={t} />
      )}
      </div>
      )}
      {part === "portal" && !(event.registrationConnected || event.kind === "membership") && <p className="text-[13px] text-ink-secondary">{t("portalTab.notConnected")}</p>}
      {part === "portal" && (event.registrationConnected || event.kind === "membership") && <PortalSettings eventId={eventId} event={event} onSaved={onSaved} t={t} />}
      {part === "portal" && (event.registrationConnected || event.kind === "membership") && <PortalCardLayout eventId={eventId} t={t} />}
    </div>
  );
}

// "Odpojit od Lidé": unlink this event's participants from the people list for good
// (both stay; never relinked, nothing sent) -- see /api/events/[id]/people-unlink.
function PeopleUnlink({ eventId, unlinked, onDone, t }: { eventId: string; unlinked: boolean; onDone: () => void; t: (key: string, vars?: Record<string, string>) => string }) {
  const confirm = useConfirm();
  const [linked, setLinked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch(`/api/events/${eventId}/people-unlink`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setLinked(d?.linked ?? null))
      .catch(() => {});
  }, [eventId, unlinked]);

  async function run(action: "unlink" | "allow") {
    if (action === "unlink" && !(await confirm({ message: t("peopleUnlink.confirm", { count: String(linked ?? 0) }), danger: true }))) return;
    setBusy(true);
    await fetch(`/api/events/${eventId}/people-unlink`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    setBusy(false);
    onDone();
  }

  return (
    <div className="mt-6 flex max-w-md flex-col gap-2 border-t border-mist pt-4">
      <h4 className="text-[14px] font-semibold text-ink">{t("peopleUnlink.title")}</h4>
      {unlinked ? (
        <>
          <p className="text-[12.5px] text-ink-secondary">{t("peopleUnlink.isUnlinked")}</p>
          <button type="button" onClick={() => run("allow")} disabled={busy} className="self-start text-[13px] text-ember hover:underline disabled:opacity-50">
            {t("peopleUnlink.allow")}
          </button>
        </>
      ) : (
        <>
          <p className="text-[12.5px] text-ink-secondary">{t("peopleUnlink.hint", { count: String(linked ?? "…") })}</p>
          <button type="button" onClick={() => run("unlink")} disabled={busy} className="self-start rounded-lg border border-red-300 bg-paper-2 px-3 py-1.5 text-[13px] text-red-600 hover:bg-red-50 disabled:opacity-50">
            {t("peopleUnlink.button")}
          </button>
        </>
      )}
    </div>
  );
}

// Name and dates, changeable after creating the event (e.g. a test date put in by mistake).
// Místo konání (2026-12-19): here for every event type -- before in the portal card (camp) and Vstupenky (tickets).
function EventBasicsForm({ event, onSaved, t }: { event: { id: string; name: string; startDate: string; endDate: string; isTest?: boolean; location: string | null }; onSaved: () => void; t: (key: string, vars?: Record<string, string>) => string }) {
  const day = (iso: string) => iso.slice(0, 10);
  const [name, setName] = useState(event.name);
  const [start, setStart] = useState(day(event.startDate));
  const [end, setEnd] = useState(day(event.endDate));
  const [place, setPlace] = useState(event.location ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const changed = name.trim() !== event.name || start !== day(event.startDate) || end !== day(event.endDate) || place.trim() !== (event.location ?? "");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    const res = await fetch(`/api/events/${event.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name.trim(), startDate: start, endDate: end, location: place.trim() || null }) });
    setSaving(false);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg({ ok: false, text: t(data.error === "bad_dates" ? "eventBasics.badDates" : "feeSettings.errorSaveFailed") });
    setMsg({ ok: true, text: t("eventBasics.saved") });
    onSaved();
  }

  return (
    <div>
      <h3 className="mb-3 text-[15px] font-semibold text-ink">{t("eventBasics.title")}</h3>
      <form onSubmit={save} className="flex max-w-md flex-col gap-2">
        <label className="text-[13px] text-ink-secondary">
          {t("eventBasics.name")}
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} className={inputClass + " mt-1"} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[13px] text-ink-secondary">
            {t("eventBasics.start")}
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} required className={inputClass + " mt-1"} />
          </label>
          <label className="text-[13px] text-ink-secondary">
            {t("eventBasics.end")}
            <input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} required className={inputClass + " mt-1"} />
          </label>
        </div>
        <label className="text-[13px] text-ink-secondary">
          {t("ticketSettings.location")}
          <input value={place} onChange={(e) => setPlace(e.target.value)} maxLength={300} className={inputClass + " mt-1"} />
        </label>
        <p className="text-[12px] text-ink-secondary">{t("eventBasics.hint")}</p>
        {/* Test event (audit 2026-11-05): saved right away, on its own. */}
        <label className="mt-1 flex items-start gap-2 text-[13px] text-ink">
          <input
            type="checkbox"
            className="mt-0.5"
            defaultChecked={!!event.isTest}
            onChange={async (e) => {
              const res = await fetch(`/api/events/${event.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isTest: e.target.checked }) }).catch(() => null);
              setMsg(res?.ok ? { ok: true, text: t("eventBasics.saved") } : { ok: false, text: t("feeSettings.errorSaveFailed") });
              if (res?.ok) onSaved();
            }}
          />
          <span>
            {t("testEvent.checkbox")}
            <span className="block text-[12px] text-ink-secondary">{t("testEvent.hint")}</span>
          </span>
        </label>
        {msg && <p className={`text-[13px] ${msg.ok ? "text-pine" : "text-red-600"}`}>{msg.text}</p>}
        <button type="submit" disabled={saving || !changed || !name.trim()} className="self-start rounded-lg bg-ember px-4 py-2 text-[14px] font-medium text-white hover:bg-ember-hover disabled:opacity-50">
          {t("common.save")}
        </button>
      </form>
    </div>
  );
}

function ModulesTab({ eventId, t }: { eventId: string; t: (key: string, vars?: Record<string, string>) => string }) {
  const [modules, setModules] = useState<ModuleState[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    const res = await fetch(`/api/events/${eventId}/modules`);
    if (res.ok) setModules(await res.json());
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, [eventId]);

  // U4 (audit 2026-11-05): the box flips at once, the PATCHes go one at a time in click order, a failed one
  // flips back with an error; no reload in between, so rapid clicks are never overwritten.
  const [enqueue] = useState(serialQueue);
  const [saved, setSaved] = useState(false);
  function toggleModule(moduleKey: ModuleKey, enabled: boolean) {
    setError(null);
    setSaved(false);
    // The dependent switches move with it (src/lib/module-kinds.ts moduleChanges); the server does the same.
    const changes = new Map(moduleChanges(moduleKey, enabled).map((c) => [c.key, c.enabled]));
    const prev = modules;
    setModules((ms) => ms.map((m) => (changes.has(m.moduleKey) ? { ...m, enabled: changes.get(m.moduleKey)! } : m)));
    enqueue(async () => {
      const res = await fetch(`/api/events/${eventId}/modules`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ moduleKey, enabled }),
      }).catch(() => null);
      if (!res?.ok) throw new Error("save failed");
    }).then(
      () => setSaved(true),
      () => {
        setModules((ms) => ms.map((m) => (changes.has(m.moduleKey) ? { ...m, enabled: prev.find((p) => p.moduleKey === m.moduleKey)?.enabled ?? false } : m)));
        setError(t("accessTab.errorSaveFailed"));
      }
    );
  }

  if (loading) return <div className="p-4 text-[14px] text-ink-secondary">{t("common.loading")}</div>;

  const moduleLabel = (key: ModuleKey) =>
    t(
      key === "bills"
        ? "accessTab.moduleBills"
        : key === "health"
          ? "accessTab.moduleHealth"
          : key === "mail"
            ? "accessTab.moduleMail"
            : key === "bank"
              ? "accessTab.moduleBank"
              : key === "participants"
                ? "accessTab.moduleParticipants"
                : key === "tickets"
                  ? "accessTab.moduleTickets"
                  : key === "kitchen"
                    ? "accessTab.moduleKitchen"
                    : key === "adults" || key === "registration" || key === "portal"
                      ? `accessTab.module_${key}`
                      : "accessTab.modulePlanning"
    );

  const people = PEOPLE_PARTS.map((k) => modules.find((m) => m.moduleKey === k)).filter((m) => m !== undefined);
  const kitchenOn = !!modules.find((m) => m.moduleKey === "kitchen")?.enabled;
  const HINTS: Partial<Record<ModuleKey, string>> = { health: "accessTab.needsChildren", mail: "accessTab.needsChildren", registration: "accessTab.needsChildren", portal: "accessTab.needsChildren" };
  const moduleRow = (m: ModuleState) => {
    // Kuchyně counts the adults' portions, so Dospělí na akci is on with it.
    const forced = m.moduleKey === "adults" && kitchenOn;
    const enabled = m.enabled || forced;
    return (
      <label key={m.moduleKey} className="flex flex-wrap items-center gap-x-2 text-[14px] text-ink">
        <input type="checkbox" checked={enabled} disabled={forced} onChange={(e) => toggleModule(m.moduleKey, e.target.checked)} className="h-4 w-4" />
        {moduleLabel(m.moduleKey)}
        <span className="text-[12px] text-ink-secondary">
          ({enabled ? t("accessTab.moduleOn") : t("accessTab.moduleOff")}
          {forced ? ` · ${t("accessTab.adultsByKitchen")}` : HINTS[m.moduleKey] ? ` · ${t(HINTS[m.moduleKey]!)}` : ""})
        </span>
      </label>
    );
  };

  return (
    <div>
      {error && <p className="mb-4 text-[14px] text-red-600">{error}</p>}

      <h2 className="mb-1 text-[16px] font-semibold text-ink">{t("accessTab.modulesTitle")}</h2>
      <p className="mb-3 text-[12px] text-ink-secondary">{t("accessTab.modulesHelp")}</p>
      {saved && !error && <p className="mb-2 text-[13px] text-pine">{t("eventBasics.saved")}</p>}
      <div className="flex flex-col gap-2">
        {modules.filter((m) => !PEOPLE_PARTS.includes(m.moduleKey)).map((m, i) => (
          <Fragment key={m.moduleKey}>
            {/* "Lidé na akci" right after Účtenky: its four parts as one group. */}
            {i === 1 && people.length > 0 && (
              <fieldset className="rounded-lg border border-mist px-3 pb-2 pt-1">
                <legend className="px-1 text-[13px] font-medium text-ink">{t("accessTab.peopleGroup")}</legend>
                <p className="mb-2 text-[12px] text-ink-secondary">{t("accessTab.peopleGroupHelp")}</p>
                <div className="flex flex-col gap-2">{people.map(moduleRow)}</div>
              </fieldset>
            )}
            {moduleRow(m)}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

function AccessTab({ eventId, kind, t }: { eventId: string; kind: string; t: (key: string, vars?: Record<string, string>) => string }) {
  // Only modules people are granted; the "Lidé na akci" switches follow the roster (src/lib/module-kinds.ts).
  const MODULE_KEYS = grantableModules(kind);
  const [rows, setRows] = useState<AccessRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    const accessRes = await fetch(`/api/events/${eventId}/module-access`);
    if (accessRes.ok) {
      setRows(await accessRes.json());
    } else if (accessRes.status === 403) {
      // Non-admins can't see the user access grid.
      setRows([]);
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, [eventId]);

  async function toggleGrant(userId: string, moduleKey: ModuleKey, grant: boolean) {
    setError(null);
    const res = await fetch(`/api/events/${eventId}/module-access`, {
      method: grant ? "POST" : "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, moduleKey }),
    });
    if (!res.ok) {
      setError(t("accessTab.errorSaveFailed"));
      return;
    }
    load();
  }

  if (loading) return <div className="p-4 text-[14px] text-ink-secondary">{t("common.loading")}</div>;

  const moduleLabel = (key: ModuleKey) =>
    t(
      key === "bills"
        ? "accessTab.moduleBills"
        : key === "health"
          ? "accessTab.moduleHealth"
          : key === "mail"
            ? "accessTab.moduleMail"
            : key === "bank"
              ? "accessTab.moduleBank"
              : key === "participants"
                ? "accessTab.moduleParticipants"
                : key === "tickets"
                  ? "accessTab.moduleTickets"
                  : key === "kitchen"
                    ? "accessTab.moduleKitchen"
                    : key === "adults" || key === "registration" || key === "portal"
                      ? `accessTab.module_${key}`
                      : "accessTab.modulePlanning"
    );

  return (
    <div>
      {error && <p className="mb-4 text-[14px] text-red-600">{error}</p>}

      {rows.length > 0 && (
        <>
          <h2 className="mb-1 text-[16px] font-semibold text-ink">{t("accessTab.usersTitle")}</h2>
          <p className="mb-3 text-[12px] text-ink-secondary">{t("accessTab.usersHelp")}</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] border-collapse">
              <thead>
                <tr className="border-b border-mist text-left">
                  <th className="p-2 text-[12px] font-medium text-ink-secondary">{t("accessTab.colUser")}</th>
                  {MODULE_KEYS.map((key) => (
                    <th key={key} className="p-2 text-[12px] font-medium text-ink-secondary">
                      {moduleLabel(key)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b border-mist/60">
                    <td className="p-2 text-[14px] text-ink">
                      {row.displayName}
                      <div className="text-[12px] text-ink-secondary">{row.email}</div>
                    </td>
                    {MODULE_KEYS.map((key) => {
                      return (
                        <td key={key} className="p-2 text-[14px] text-ink">
                          {/* Banka is granted to admins too (private transactions). */}
                          {row.role === "admin" && key !== "bank" ? (
                            <span className="text-[12px] text-ink-secondary">{t("accessTab.shortcutAdmin")}</span>
                          ) : (
                            <input
                              type="checkbox"
                              checked={row.access[key]}
                              onChange={(e) => toggleGrant(row.id, key, e.target.checked)}
                              className="h-4 w-4"
                            />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
