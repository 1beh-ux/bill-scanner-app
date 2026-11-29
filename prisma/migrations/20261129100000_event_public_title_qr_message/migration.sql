-- 2026-11-29: name for parents + QR payment message (both optional). Additive.
ALTER TABLE "events" ADD COLUMN "public_title" TEXT;
ALTER TABLE "events" ADD COLUMN "qr_message" TEXT;
