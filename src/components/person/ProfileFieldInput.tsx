"use client";

import { toBoolean } from "@/lib/participant-fields";

// One field's input on the person page (moved from the Lidé profile, 2026-11-30): yes / no, choice, long text, or
// a typed input; a built-in (name, date of birth) is a plain text / date input. Values are plain strings ("true" /
// "false" for yes-no), as everywhere.
type T = (key: string, vars?: Record<string, string>) => string;
const inputClass = "w-full rounded-lg border border-mist bg-paper-2 px-3 py-2 text-[14px] text-ink focus:outline-none focus:ring-1 focus:ring-ember";

export default function ProfileFieldInput({ field, value, onChange, t }: { field: { key: string; label: string; fieldType: string; options: unknown; portalAccess?: string | null }; value: string; onChange: (v: string) => void; t: T }) {
  const badge = field.portalAccess && field.portalAccess !== "hidden" && <span className="ml-1.5 rounded bg-paper-2 px-1.5 py-0.5 text-[11px] text-ink-secondary">{t(`portalAccess.${field.portalAccess}`)}</span>;
  if (field.fieldType === "boolean" || field.fieldType === "consent") {
    return (
      <label className="flex items-center gap-2 text-[13px] text-ink-secondary">
        <input type="checkbox" checked={toBoolean(value, field.options) === "true"} onChange={(e) => onChange(String(e.target.checked))} />
        {field.label}
        {badge}
      </label>
    );
  }
  const options = Array.isArray(field.options) ? field.options.filter((o): o is string => typeof o === "string") : [];
  return (
    <label className="text-[13px] text-ink-secondary">
      {field.label}
      {badge}
      {field.fieldType === "select" ? (
        <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass + " mt-1"}>
          <option value="">—</option>
          {[...new Set([...options, ...(value && !options.includes(value) ? [value] : [])])].map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : field.fieldType === "longtext" || field.fieldType === "multi" || field.fieldType === "text" ? (
        <textarea rows={field.fieldType === "text" ? 1 : 3} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass + " mt-1 [field-sizing:content]"} />
      ) : (
        <input
          type={field.fieldType === "number" ? "number" : field.fieldType === "date" ? "date" : field.fieldType === "email" ? "email" : field.fieldType === "phone" ? "tel" : "text"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={inputClass + " mt-1"}
        />
      )}
    </label>
  );
}
