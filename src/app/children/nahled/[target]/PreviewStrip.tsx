"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { PREVIEW_BLOCKED_EVENT } from "@/components/embed/embed-client";

// The orange strip of "Zobrazit jako rodič" (like "Zobrazit jako" for another user): whose portal it is, that
// nothing is saved, and a flash when something would have been.
export default function PreviewStrip({ name, back }: { name: string; back: string }) {
  const { t } = useTranslations();
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const on = () => {
      setBlocked(true);
      clearTimeout(timer);
      timer = setTimeout(() => setBlocked(false), 4000);
    };
    window.addEventListener(PREVIEW_BLOCKED_EVENT, on);
    return () => (window.removeEventListener(PREVIEW_BLOCKED_EVENT, on), clearTimeout(timer));
  }, []);
  return (
    <div className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 bg-ember px-4 py-2 text-[13px] font-medium text-white print:hidden">
      <span>
        {t("portalPreview.strip", { name })}
        {blocked && <span className="ml-2 rounded bg-white/25 px-2 py-0.5">{t("portalPreview.blocked")}</span>}
      </span>
      <Link href={back} className="rounded-lg bg-white/15 px-3 py-1 hover:bg-white/25">
        {t("portalPreview.close")}
      </Link>
    </div>
  );
}
