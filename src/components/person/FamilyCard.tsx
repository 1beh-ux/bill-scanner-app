"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "@/lib/i18n";
import { useConfirm } from "@/components/ConfirmDialog";

// The person page's "Rodina" card (2026-12-01): the family and its members; with the "editFamily" function, add a
// person (into this family -- or, when the person has none, a new family of the two) and take a member out.
// Organization admins (the families API checks).
type Person = { id: string; name: string; dateOfBirth: string | null; familyId: string | null };
type Family = { id: string; name: string; members: { id: string; name: string }[] };
const btn = "rounded-lg border border-mist px-2.5 py-1 text-[12.5px] text-ink hover:bg-paper-2 disabled:opacity-50";
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export default function FamilyCard({ childId, name, familyId, editable, onChanged }: { childId: string; name: string; familyId: string | null; editable: boolean; onChanged: () => void }) {
  const { t } = useTranslations();
  const confirm = useConfirm();
  const [family, setFamily] = useState<Family | null>(null);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () =>
    fetch("/api/families")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { families: Family[] } | null) => setFamily(d?.families.find((f) => f.id === familyId) ?? null))
      .catch(() => {});
  useEffect(() => {
    if (familyId) {
      load();
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFamily(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [familyId]);
  useEffect(() => {
    if (!adding || people) return;
    fetch("/api/children").then((r) => (r.ok ? r.json() : null)).then((d: { children: Person[] } | null) => d && setPeople(d.children)).catch(() => {});
  }, [adding, people]);
  const members = useMemo(() => family?.members ?? [], [family]);
  const found = useMemo(() => {
    const n = fold(q.trim());
    return n.length < 2 ? [] : (people ?? []).filter((p) => p.id !== childId && !members.some((m) => m.id === p.id) && fold(p.name).includes(n)).slice(0, 8);
  }, [q, people, childId, members]);
  async function post(body: object) {
    setBusy(true);
    const res = await fetch("/api/families", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy(false);
    return !!res?.ok;
  }
  async function add(p: Person) {
    if (p.familyId && !(await confirm({ message: t("families.moveOneConfirm", { name: p.name }) }))) return;
    const ok = familyId
      ? await post({ action: "add", familyId, childId: p.id })
      : await post({ action: "create", name: t("families.defaultName", { surname: name.trim().split(/\s+/).pop() ?? "" }), childIds: [childId, p.id], move: true });
    if (ok) {
      setQ("");
      setAdding(false);
      onChanged();
      if (familyId) load();
    }
  }
  return (
    <section className="rounded-lg border border-mist bg-paper p-3">
      <h2 className="mb-2 text-[12.5px] font-semibold uppercase tracking-wide text-ink-secondary">{t("families.cardTitle")}</h2>
      {family ? (
        <>
          <p className="mb-1 text-[14px] font-medium text-ink">{family.name}</p>
          <ul className="flex flex-col gap-1 text-[13.5px]">
            {members.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2">
                {m.id === childId ? <span className="text-ink">{m.name}</span> : <Link href={`/children/${m.id}`} className="text-ember hover:underline">{m.name}</Link>}
                {editable && (
                  <button type="button" disabled={busy} onClick={async () => (await confirm({ message: t("families.removeConfirm", { name: m.name }), danger: true })) && (await post({ action: "remove", childId: m.id })) && (m.id === childId ? onChanged() : load())} className="text-[12px] text-red-600 hover:underline">
                    {t("families.removeMember")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-[13px] text-ink-secondary">{t("families.noFamily")}</p>
      )}
      {editable && (
        <div className="mt-2 flex flex-col gap-1.5">
          {!adding ? (
            <button type="button" onClick={() => setAdding(true)} className={btn + " self-start"}>
              + {t(family ? "families.addPerson" : "families.makeFamily")}
            </button>
          ) : (
            <>
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("families.searchPerson")} className="rounded-lg border border-mist bg-paper-2 px-2 py-1 text-[13px]" />
              {found.map((p) => (
                <button key={p.id} type="button" disabled={busy} onClick={() => add(p)} className="rounded px-2 py-1 text-left text-[13px] hover:bg-paper-2">
                  {p.name}
                  {p.dateOfBirth && <span className="text-ink-secondary"> · {new Date(p.dateOfBirth).toLocaleDateString("cs-CZ", { timeZone: "UTC" })}</span>}
                  {p.familyId && <span className="text-ink-secondary"> · {t("families.hasFamily")}</span>}
                </button>
              ))}
              <button type="button" onClick={() => (setAdding(false), setQ(""))} className={btn + " self-start"}>
                {t("common.cancel")}
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
