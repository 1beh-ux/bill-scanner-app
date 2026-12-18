# Vstupenky: what recent development could add (2026-12-18)

Analysis only: nothing here is built. Pick numbers, then I build them on staging.

Done today (staging): Vstupenky settings as a sub-menu (Prodej: Druhy a limity / Platba / Portál; U vchodu),
Texty na webu moved to Veřejná stránka, the 3 e-mails + the ticket (PDF) under Pošta → Vstupenky,
Exporty do tabulek → Objednávky vstupenek.

## What tickets have today

Price types with capacity, max per order, sales end, VS prefix, payment QR, Fio auto-check (interval), manual
"zaplaceno", resend, cancel (+ delete of cancelled), the portal sale, ticket-form fields (Pole), public texts,
look (Vzhled), PDF ticket (text or Google Doc template), door scanner (secret link), orders list with search,
CSV / Drive export, payments to review.

## Proposals (most useful first)

1. **Reminder for unpaid orders + automatic cancel.** An e-mail "Připomínka platby" N days after ordering when
   still unpaid, and optionally cancel after M days (the tickets go back on sale). Same pattern as Automatizace
   (rule + template in Pošta → Vstupenky), logged per order, once.
2. **Copy / notification to the organizers.** Today nobody in the team hears about a new or paid order. Reuse the
   Pošta per-template choice from participants (copy of the whole e-mail as CC, or a short notification to set
   addresses) for the ticket e-mails.
3. **E-mail to the buyers.** "Poslat e-mail" for orders: pick paid / unpaid / all (or by ticket type) and send an
   own template (info before the ball, parking, programme). Reuses Vlastní šablony + the compose page.
4. **Orders list columns (Sloupce) + filters**, as in Účastníci: show/hide/reorder columns, the ticket-form
   answers as columns, filter by status and ticket type; the CSV download uses the same columns.
5. **Door list for printing / offline.** A printable list of paid orders (name, count, type, ticket numbers) as a
   fallback when the phone or network fails at the door.
6. **Small fixes.** Ticket e-mail variables in Pole → Proměnné link to Vstupenky instead of Pošta; the checklist
   on Akce could also check the sender mailbox and the ticket template for public events.

## Not recommended now

Discount / promo codes, seat maps, linking buyers to Lidé (buyers are not members; the portal sale covers members).
