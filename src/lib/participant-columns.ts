import { FIXED_PARTICIPANT_FIELDS } from "@/lib/fixed-participant-fields";
import { formatFieldValue, type ParticipantFieldDef } from "@/lib/participant-fields";

// A participant row as GET /api/events/[id]/participants returns it -- enough to
// show any optional list column (participant list, Zdraví list).
export type ColumnParticipant = {
  customFieldValues: Record<string, string> | null;
  guardian: { name: string | null; email: string; relationship: string | null; phone: string | null } | null;
  computed: { price: number | null; var_symb: string; contact_email: string };
};

// Fixed fields every list already shows as its own column (name, first name, surname, Skupina, date of birth / age,
// status, contact e-mail) -- every OTHER field can be an optional column (2026-12-05: Dospělý / dítě, Poznámka,
// guardians, calculated, … were left out of some pickers).
const OWN_COLUMN_KEYS = new Set(["Name", "participant_first_name", "participant_last_name", "skupina", "datum_narozeni", "registrace", "Email"]);
export const isOptionalColumn = (f: { key: string; fieldType: string }) => !OWN_COLUMN_KEYS.has(f.key) && f.fieldType !== "image";

/** Display value of an optional column: guardian/computed fields resolved, custom (incl. combined) formatted. */
export function columnValue(field: ParticipantFieldDef, p: ColumnParticipant): string {
  if (field.kind === "guardian") {
    const prop = FIXED_PARTICIPANT_FIELDS.find((f) => f.key === field.key)?.guardianProp;
    const raw = prop ? p.guardian?.[prop] : undefined;
    // Lists without the guardian row (Přehled dokumentů) get it computed by the server.
    return raw || p.customFieldValues?.[field.key] || "—";
  }
  // Fixed fields (Dospělý / dítě, Poznámka k přihlášce, …): computed by the server.
  if (field.kind === "builtin") return p.customFieldValues?.[field.key] || "—";
  if (field.kind === "computed") {
    if (field.key === "price") return p.computed.price != null ? `${p.computed.price} Kč` : "—";
    if (field.key === "var_symb") return p.computed.var_symb || "—";
    if (field.key === "Email") return p.computed.contact_email || "—";
    // Every other calculated field (Členství (rok akce), Cenová kategorie, Podrobné údaje) comes computed by the server.
    return p.customFieldValues?.[field.key] || "—";
  }
  return formatFieldValue(p.customFieldValues?.[field.key], field.fieldType, field.options);
}
