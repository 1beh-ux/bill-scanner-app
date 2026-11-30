// Saving a new field / section order from the person page (2026-11-30): the organization's field order + each
// field's section (Pole's order API), the level when a field moved between Základní and Podrobné, and the sections'
// order. One order for everything -- what parents see. Client side; organization admins (the APIs check).
export async function saveFieldOrder(
  order: { key: string; section: string | null; level: "basic" | "detailed" }[],
  sectionOrder: string[],
  all: { key: string; level?: string | null }[],
  sections: { key: string; label: string }[]
): Promise<boolean> {
  const byKey = new Map(all.map((f) => [f.key, f]));
  const shown = new Set(order.map((o) => o.key));
  const items = [...order.map((o) => ({ key: o.key, profileSection: o.section })), ...all.filter((f) => !shown.has(f.key)).map((f) => ({ key: f.key }))];
  const res = await fetch("/api/participant-field-templates/order", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }) }).catch(() => null);
  const levels = order.filter((o) => (byKey.get(o.key)?.level ?? "basic") !== o.level);
  await Promise.all(levels.map((o) => fetch(`/api/participant-field-templates/${encodeURIComponent(o.key)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ level: o.level }) }).catch(() => null)));
  const secs = sectionOrder.map((k) => sections.find((x) => x.key === k)).filter(Boolean);
  const res2 = await fetch("/api/organizations/profile-sections", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sections: secs }) }).catch(() => null);
  return !!res?.ok && !!res2?.ok;
}
