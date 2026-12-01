"use client";

import PersonBlocks from "@/components/person/PersonBlocks";
import RegistrationBlocks from "@/components/person/RegistrationBlocks";
import type { LayoutEntry, ViewConfig, ViewContext, ViewsSetting } from "@/lib/person-view";

// Small shared pieces of the person page's layout (2026-11-30).
type T = (key: string, vars?: Record<string, string>) => string;

/** The person's own cards when there is a person (and the viewer may see Lidé), else none. */
export function PersonBlocksOrNone({ childId, view, children, onChanged }: { childId: string | null; view: ViewConfig; children: (cards: Record<string, React.ReactNode>) => React.ReactNode; onChanged?: () => void }) {
  if (!childId) return <>{children({})}</>;
  return (
    <PersonBlocks childId={childId} view={view} onChanged={onChanged}>
      {children}
    </PersonBlocks>
  );
}

export const pick = (cards: Record<string, React.ReactNode>, keys: string[]) => Object.fromEntries(keys.filter((k) => k in cards).map((k) => [k, cards[k]]));

/** The cards' names (the layout editor, Pohledy). */
export const cardTitles = (t: T): Record<string, string> => ({
  ...Object.fromEntries(["guardians", "registration", "eventAnswers", "healthNotes", "diet", "incidents", "medsReported", "medPlans", "parentQuestions", "allEvents", "communication", "personDocuments", "changes", "family"].map((b) => [b, t(`viewSettings.block.${b}`)])),
  delete: t("personDelete.title"),
});

/** Saves a view's layout into the organization's or the event's view settings (the one source). */
export async function saveViewLayout(scope: "org" | "event", eventId: string | null, views: ViewsSetting, ctx: ViewContext, layout: LayoutEntry[]): Promise<boolean> {
  const next = { ...views, [ctx]: { ...(views[ctx] ?? {}), layout } };
  const res = await fetch("/api/person-view", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope, eventId, views: next }) }).catch(() => null);
  return !!res?.ok;
}

/** The registration's cards when one is picked (Lidé), else none. */
export function RegistrationOrNone({ sel, view, templateKeys, children }: { sel: { eventId: string; participantId: string; eventName: string } | null; view: ViewConfig; templateKeys: Set<string>; children: (cards: Record<string, React.ReactNode>) => React.ReactNode }) {
  if (!sel) return <>{children({})}</>;
  return (
    <RegistrationBlocks key={sel.participantId} eventId={sel.eventId} participantId={sel.participantId} eventName={sel.eventName} view={view} isAdmin templateKeys={templateKeys}>
      {children}
    </RegistrationBlocks>
  );
}
