-- Tables for public events (2026-12-22): the table a ticket (a place at a table) sits at.
ALTER TABLE "tickets" ADD COLUMN "table_no" INTEGER;
