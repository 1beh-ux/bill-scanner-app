"use client";

// A calculated field shown like any other (2026-11-29): its value, read-only, with the "ƒ" mark whose hover says
// what it is calculated from (src/lib/calculated-display.ts). Never editable -- change the inputs instead.
type T = (key: string, vars?: Record<string, string>) => string;
export type CalcInfo = { kind: string; from: string; how?: Record<string, string> };

/**
 * The hover: what it's calculated from AND how (2026-11-29) -- e.g. "Vypočteno: věk v celých letech z pole Datum
 * narození, k začátku akce". One text for the admin, the exports and the parent portal.
 */
export function calcHint(c: CalcInfo, t: T): string {
  const h = c.how ?? {};
  const q = (v: string | undefined) => `„${v ?? ""}“`;
  switch (c.kind) {
    case "age":
      return t("calc.how.age", { from: c.from, asOf: h.asOf === "date" ? t("calc.asOf.date", { date: h.date ?? "" }) : t(`calc.asOf.${h.asOf ?? "event_start"}`) });
    case "join":
      return t("calc.how.join", { from: c.from, sep: q(h.sep === " " ? t("calc.space") : h.sep) });
    case "template":
      return t("calc.how.template", { text: q(h.text) });
    case "if":
      return t("calc.how.if", { from: c.from, test: t(`calc.test.${h.test ?? "filled"}`, { value: h.value ?? "" }), then: q(h.then), else: q(h.else) });
    case "contact":
      return t("calc.how.contact", { adult: h.adult === "field" ? t("calc.adult.field", { from: c.from }) : t(`calc.adult.${h.adult ?? "auto"}`), guardians: t(`calc.guardians.${h.guardians ?? "first"}`) });
    default:
      return t(`calc.app.${h.id ?? "other"}`);
  }
}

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
