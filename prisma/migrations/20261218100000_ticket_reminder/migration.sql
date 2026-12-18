-- Payment reminder of unpaid ticket orders (2026-12-18).
ALTER TABLE "ticket_orders" ADD COLUMN "reminder_sent_at" TIMESTAMP(3);
