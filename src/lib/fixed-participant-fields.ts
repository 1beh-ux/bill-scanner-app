import type { ParticipantFieldSurface, ParticipantFieldType, ComputedFieldType } from "@/generated/prisma";

// Deliberately prisma-free -- this constant is imported by client
// components too (the import-mapping page needs builtinProp/guardianProp
// to resolve targets), so pulling in `@/lib/prisma` here would drag
// server-only code into the browser bundle. The DB-touching seed helper
// lives in src/lib/participant-field-seed.ts instead.
export type FixedFieldDef = {
  key: string;
  kind: "builtin" | "guardian" | "computed";
  fieldType: ParticipantFieldType;
  label: string;
  defaultSurfaces: ParticipantFieldSurface[];
  builtinProp?: "name" | "firstName" | "lastName" | "groupName" | "dateOfBirth" | "registrationStatus" | "isAdult" | "portalNote";
  guardianProp?: "name" | "email" | "relationship" | "phone";
  computedType?: ComputedFieldType;
};

// The fixed, non-deletable rows every event gets alongside its custom
// fields -- one unified list instead of a separate MergeVariable registry.
// Keys for the builtin/guardian/computed rows are NOT free to rename: they
// match, 1:1, the {{key}} placeholders already baked into the real
// production document templates (Pavel's Drive "Templaty" folder), lifted
// verbatim from the old scripts/seed-document-merge-variables.ts. Two
// guardian-name rows (zast_jmeno / zak_zast_jmeno) exist because the two
// live templates never agreed on a name for that field -- both resolve the
// same guardian.name value.
export const FIXED_PARTICIPANT_FIELDS: FixedFieldDef[] = [
  {
    key: "Name",
    kind: "builtin",
    fieldType: "text",
    label: "Jméno a příjmení dítěte",
    builtinProp: "name",
    defaultSurfaces: ["list", "health_list", "health_detail", "mail_list", "documents", "email", "import"],
  },
  {
    // New (Part 1 of the participants/settings prompt) -- name/surname split into
    // dedicated fields, kept separate from the "Name" row above (which stays the
    // maintained full display name -- see the Participant.name schema comment)
    // so existing document templates keyed on {{Name}} are untouched.
    key: "participant_first_name",
    kind: "builtin",
    fieldType: "text",
    label: "Jméno (křestní)",
    builtinProp: "firstName",
    defaultSurfaces: ["documents", "email", "import"],
  },
  {
    key: "participant_last_name",
    kind: "builtin",
    fieldType: "text",
    label: "Příjmení",
    builtinProp: "lastName",
    defaultSurfaces: ["documents", "email", "import"],
  },
  {
    key: "datum_narozeni",
    kind: "builtin",
    fieldType: "date",
    label: "Datum narození",
    builtinProp: "dateOfBirth",
    defaultSurfaces: ["list", "documents", "email", "import"],
  },
  {
    key: "skupina",
    kind: "builtin",
    fieldType: "text",
    label: "Skupina",
    builtinProp: "groupName",
    defaultSurfaces: ["list", "import"],
  },
  {
    key: "registrace",
    kind: "builtin",
    fieldType: "text",
    label: "Stav registrace",
    builtinProp: "registrationStatus",
    defaultSurfaces: ["list"],
  },
  // 2026-12-04: the form's own questions as real fixed fields, so they can be used everywhere (lists, health,
  // Pošta, e-mails, documents, exports) like any other. Read-only here: the form / the portal set them.
  {
    key: "dospely",
    kind: "builtin",
    fieldType: "text",
    label: "Dospělý / dítě",
    builtinProp: "isAdult",
    defaultSurfaces: [],
  },
  {
    key: "poznamka_k_prihlasce",
    kind: "builtin",
    fieldType: "text",
    label: "Poznámka k přihlášce",
    builtinProp: "portalNote",
    defaultSurfaces: [],
  },
  {
    key: "zast_jmeno",
    kind: "guardian",
    fieldType: "text",
    label: "Jméno zákonného zástupce",
    guardianProp: "name",
    defaultSurfaces: ["documents", "email", "import"],
  },
  {
    key: "zak_zast_jmeno",
    kind: "guardian",
    fieldType: "text",
    label: "Jméno zákonného zástupce (posudek)",
    guardianProp: "name",
    defaultSurfaces: ["documents", "email"],
  },
  {
    key: "vztah",
    kind: "guardian",
    fieldType: "text",
    label: "Vztah k dítěti",
    guardianProp: "relationship",
    defaultSurfaces: ["documents", "email", "import"],
  },
  {
    key: "zast_telefon",
    kind: "guardian",
    fieldType: "text",
    label: "Telefon zákonného zástupce",
    guardianProp: "phone",
    defaultSurfaces: ["documents", "email", "import"],
  },
  {
    // Kind changed from "guardian" (plain guardians[0].email) to "computed"
    // (Part 1: first guardian with receivesCommunications, else the first) --
    // the key stays "Email" so existing document templates keyed on
    // {{Email}} keep resolving, just to a better-chosen address.
    key: "Email",
    kind: "computed",
    fieldType: "text",
    label: "Kontaktní e-mail",
    computedType: "contact_email",
    // Not used for merge (kind=computed takes over that) -- kept so the import page's
    // "guardian e-mail" mapping target (matched by guardianProp, see participants/import/
    // page.tsx) still resolves to this field's key ("Email"); import always writes a real
    // ParticipantGuardian row, never this computed field.
    guardianProp: "email",
    defaultSurfaces: ["list", "mail_list", "documents", "email", "import"],
  },
  {
    key: "price",
    kind: "computed",
    fieldType: "number",
    label: "Cena (dle členství)",
    computedType: "effective_price",
    defaultSurfaces: ["documents", "email"],
  },
  {
    key: "var_symb",
    kind: "computed",
    fieldType: "text",
    label: "Variabilní symbol platby",
    computedType: "variable_symbol",
    defaultSurfaces: ["documents", "email"],
  },
  {
    // Ano / Ne for the event's membership year (Nastavení akce -> Akce -> Členství).
    key: "clenstvi_rok",
    kind: "computed",
    fieldType: "text",
    label: "Členství (rok akce)",
    computedType: "membership_status",
    defaultSurfaces: ["list", "mail_list", "documents", "email"],
  },
  {
    // The price category picked at registration (by the event's price rules).
    key: "cenova_kategorie",
    kind: "computed",
    fieldType: "text",
    label: "Cenová kategorie",
    computedType: "price_category",
    defaultSurfaces: ["list", "mail_list", "documents", "email"],
  },
  {
    // The detailed fields the event asks of this person: "vyplněno" / "chybí N".
    key: "podrobne_udaje",
    kind: "computed",
    fieldType: "text",
    label: "Podrobné údaje",
    computedType: "details_status",
    defaultSurfaces: ["list", "mail_list"],
  },
  {
    key: "picture",
    kind: "computed",
    fieldType: "image",
    label: "QR kód pro platbu",
    computedType: "payment_qr_image",
    defaultSurfaces: ["documents", "email"],
  },
];
