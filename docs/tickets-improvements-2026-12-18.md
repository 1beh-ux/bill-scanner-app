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

## Decisions 2026-12-18 (owner)

Built on staging: 1 (reminder + auto-cancel), 4 (orders columns + filters; Lidé got the same Sloupce + header
sort/filter as Účastníci and Zdraví), 6 (small fixes). 3, discount codes, seat maps: no. 5: the Objednávky sheet
export covers it. 2 (organizer copy): needs a little code -- ticket e-mails have no CC today; waiting for a yes.

## Proposal: reminder for invited people who haven't registered (other event types)

Today Automatizace reacts to participants (accepted, paid, documents, complete) -- people who never registered
aren't participants, so nothing can fire for them. Proposal: a rule "N days after the invitation, if not
registered → send <template>" (and optionally again M days later), for events with an invitation (membership year,
portal events): every portal invitation / link e-mail is logged per person (ChildEmailLog) -- but without the event
(the invitation is to the portal, not to one event). So the rule is "invitation sent to the person more than N days
ago (since the event's registration opened), and no registration in THIS event" -- a small extension, no new log. Same template list as Pošta (own templates allowed), sent
once per person per rule, logged like other automatic e-mails. Plus a manual version in Lidé: filter "pozván, ale
nepřihlášen" (event X) and send a template to the ticked people -- Lidé already filters by event and sends own
templates, only the "invited" state is missing.

## Proposal: linking ticket buyers to Lidé

Buyers stay buyers (no person is created for every ticket). Optional, per event: "Propojit kupující s Lidmi" pairs
an order with an existing person by e-mail (a person's or their guardian's e-mail), shown in the orders list as a
link to the person; unmatched buyers can be added to Lidé by hand ("Přidat do Lidí" as an external adult). What it
gives: Lidé person page shows "koupil(a) vstupenky na Ples 2027"; Lidé filter "byl(a) na akci" counts the ball;
e-mail to buyers can use people's data. Not: member prices by identification (needs a login -- the portal sale
already does that).
