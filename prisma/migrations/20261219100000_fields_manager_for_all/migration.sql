-- Pole (Fields Manager) for every organization (2026-12-19): new ones by default, existing ones switched on.
ALTER TABLE "organizations" ALTER COLUMN "features" SET DEFAULT ARRAY['fields_manager']::TEXT[];
UPDATE "organizations" SET "features" = array_append("features", 'fields_manager') WHERE NOT ('fields_manager' = ANY("features"));
