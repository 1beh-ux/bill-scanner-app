-- 2026-12-01: organization-wide Sheet exports of the Lidé database. Additive (a new table).
CREATE TABLE "org_sheet_exports" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sheet_id" TEXT,
    "columns" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "headers" JSONB,
    "year_mode" TEXT NOT NULL DEFAULT 'columns',
    "every_hours" INTEGER,
    "daily_at" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "append_state" JSONB,
    "last_run_at" TIMESTAMP(3),
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "org_sheet_exports_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "org_sheet_exports_organization_id_idx" ON "org_sheet_exports"("organization_id");
ALTER TABLE "org_sheet_exports" ADD CONSTRAINT "org_sheet_exports_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
