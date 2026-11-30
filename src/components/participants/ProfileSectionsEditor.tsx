"use client";

import Link from "next/link";
import type { ProfileSection } from "@/lib/portal-rules";

// The sections are defined in ONE place since 2026-11-30: Pole → Struktura (Základní, Podrobné and the own sections,
// their order, names and level). This box only points there, so nobody edits them in two places.
type T = (key: string, vars?: Record<string, string>) => string;

export default function ProfileSectionsEditor({ sections, t }: { sections: ProfileSection[]; onSaved?: (s: ProfileSection[]) => void; canEdit?: boolean; t: T }) {
  return (
    <section className="mb-6 rounded-lg border border-mist bg-paper-2 p-4">
      <h3 className="text-[15px] font-semibold text-ink">{t("profileSections.title")}</h3>
      <p className="mt-1 text-[13px] text-ink-secondary">
        {sections.map((s) => s.label).join(" · ") || "—"}
      </p>
      <p className="mt-2 text-[13px]">
        {t("structure.definedIn")}{" "}
        <Link href="/fields?tab=structure" className="text-ember hover:underline">
          {t("structure.openStructure")}
        </Link>
      </p>
    </section>
  );
}
