-- Reminder for invited people who haven't registered (2026-12-18).
ALTER TABLE "events" ADD COLUMN "invite_reminder_days" INTEGER;

CREATE TABLE "invite_reminder_sends" (
    "event_id" TEXT NOT NULL,
    "child_id" TEXT NOT NULL,
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invite_reminder_sends_pkey" PRIMARY KEY ("event_id","child_id")
);

ALTER TABLE "invite_reminder_sends" ADD CONSTRAINT "invite_reminder_sends_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
