"use client";

// A calculated field shown like any other (2026-11-29): its value, read-only, with the "ƒ" mark whose hover says
// what it is calculated from (src/lib/calculated-display.ts). Never editable -- change the inputs instead.
type T = (key: string, vars?: Record<string, string>) => string;
export type CalcInfo = { kind: string; from: string };

export const calcHint = (c: CalcInfo, t: T) => (c.from ? t(`calc.from.${c.kind}`, { from: c.from }) : t("calc.fromApp"));

export function CalcMark({ info, t }: { info: CalcInfo; t: T }) {
  return (
    <span title={calcHint(info, t)} aria-label={calcHint(info, t)} className="ml-1 cursor-help rounded bg-mist/60 px-1 align-middle text-[10.5px] font-normal text-ink-secondary">
      ƒ
    </span>
  );
}

export default function CalcValue({ label, value, info, t }: { label: string; value: string; info: CalcInfo; t: T }) {
  return (
    <div className="text-[13px] text-ink-secondary">
      {label}
      <CalcMark info={info} t={t} />
      <div className="mt-1 min-h-[2.25rem] rounded-lg border border-dashed border-mist bg-paper px-3 py-2 text-[14px] text-ink" title={calcHint(info, t)}>
        {value || "—"}
      </div>
    </div>
  );
}
