-- 2026-11-30: sections for event-only fields; event variables on the portal card. Additive.
ALTER TABLE "event_participant_fields" ADD COLUMN "profile_section" TEXT;
ALTER TABLE "event_variables" ADD COLUMN "profile_section" TEXT;
ALTER TABLE "event_variables" ADD COLUMN "portal_visible" BOOLEAN NOT NULL DEFAULT false;
