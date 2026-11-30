-- 2026-11-30: the one person view settings (optional). Additive.
ALTER TABLE "organizations" ADD COLUMN "person_views" JSONB;
ALTER TABLE "events" ADD COLUMN "person_views" JSONB;
