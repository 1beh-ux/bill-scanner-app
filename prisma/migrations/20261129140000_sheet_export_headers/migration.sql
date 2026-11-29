-- 2026-11-29: own column headers of a Sheet export (optional). Additive.
ALTER TABLE "sheet_exports" ADD COLUMN "headers" JSONB;
