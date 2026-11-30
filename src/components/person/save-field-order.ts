// Saving a new field / section order (2026-11-30, the one field structure): every field's place and section (Pole's
// order API), the field's level = its section's level, and the structure's order (Základní, Podrobné and the own
// sections). One order for everything -- what parents see. Client side; organization admins (the APIs check).
import type { StructSection } from "@/components/person/ProfileGroups";

export async function saveFieldOrder(order: { key: string; section: string }[], structure: StructSection[], all: { key: string; level?: string | null }[]): Promise<boolean> {
  const levelOf = (section: string) => (section === "basic" || section === "detailed" ? section : (structure.find((s) => s.key === section)?.level ?? "detailed"));
  const byKey = new Map(all.map((f) => [f.key, f]));
  const shown = new Set(order.map((o) => o.key));
  const items = [...order.map((o) => ({ key: o.key, profileSection: o.section === "basic" || o.section === "detailed" ? null : o.section })), ...all.filter((f) => !shown.has(f.key)).map((f) => ({ key: f.key }))];
  const res = await fetch("/api/participant-field-templates/order", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }) }).catch(() => null);
  const levels = order.filter((o) => (byKey.get(o.key)?.level ?? "basic") !== levelOf(o.section));
  await Promise.all(levels.map((o) => fetch(`/api/participant-field-templates/${encodeURIComponent(o.key)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ level: levelOf(o.section) }) }).catch(() => null)));
  const res2 = await fetch("/api/organizations/profile-sections", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ structure }) }).catch(() => null);
  return !!res?.ok && !!res2?.ok;
}
