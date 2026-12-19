# Ticket event settings: better categorization (proposal 2026-12-19)

Analysis + proposal only. Nothing is built until the owner says yes.

## Today (a public event, e.g. Ples 2027)

Left list of Nastavení akce: Akce · **Vstupenky** · **Veřejná přihláška** · Přístup · **Připojení na Google** · Rozpočet ·
**Pošta** · Plánování · Vyúčtování.

| Where | What is there |
|---|---|
| Akce | name, dates, test event, modules |
| Vstupenky → Druhy vstupenek | types + prices + per-type limit, **and** total limit, max per order, sales end, **place of the event** |
| Vstupenky → Platba | account, bank code, VS prefix, Fio check + interval, **unpaid orders** (reminder, auto-cancel) |
| Vstupenky → Rodičovský portál | offer in the portal, short info |
| Vstupenky → Kopie organizátorům | addresses + copy / notice per e-mail |
| Vstupenky → Odkaz pro kontrolu u vchodu | scan link |
| Veřejná přihláška | page on/off, address, title, text, contact · Vzhled stránky · Texty na webu + "zbývá 12" |
| Připojení na Google | Drive folders (incl. tickets folder), Exporty do tabulek (incl. Objednávky), sending mailbox |
| Pošta → Vstupenky | 4 e-mails + the ticket PDF |
| Pole (organization) | the questions on the ticket form |

## What doesn't sit right

1. **Druhy vstupenek** mixes three things: what you sell (types, prices), how much / until when (limits, sales end)
   and a fact about the event (place). The place belongs to Akce, next to the dates.
2. **Kopie organizátorům** is about e-mails; for camps the same thing (CC) lives in Pošta. Two places for one idea.
3. **"Veřejná přihláška"** is the wrong name for a ticket sale; the page is "Veřejná stránka". Its tab is long
   (page + look + 19 texts) — the same problem Vstupenky had.
4. **"zbývá 12"** is about how the public page looks, but it sits among the texts.
5. **The ticket-form questions** are set in Pole, and nothing in Vstupenky says so.
6. The **sending mailbox** is required for selling, but it lives in Připojení — only a warning in Vstupenky points
   there, without a link.

## Proposal

**Akce** — name, dates, **place** (moved here from Vstupenky), test event, modules.

**Vstupenky** (sub-menu):
- *Prodej*
  - **Druhy a ceny** — types, prices, per-type limit
  - **Limity a termín** — total limit, max per order, sales end, "ukazovat, kolik zbývá"
  - **Otázky ve formuláři** — which questions the form asks (read-only list) + link to Pole
- *Platby*
  - **Účet a kontrola plateb** — account, VS prefix, Fio check + interval
  - **Nezaplacené objednávky** — reminder, auto-cancel (own item instead of the bottom of Platba)
- *Kde se prodává*
  - **Rodičovský portál** — offer + short info
  - **Veřejná stránka →** link to the Veřejná stránka section (one place, no duplicate)
- *U vchodu*
  - **Kontrola vstupenek** — scan link

**Veřejná stránka** (renamed for ticket events; sub-menu like Vstupenky):
- **Stránka** — on/off, address, title, text, contact
- **Vzhled** — the event's look
- **Texty formuláře** — the 19 texts

**Pošta → Vstupenky**: Po objednání · Připomínka platby · Vstupenky · Zrušení · Vstupenka (PDF) · **Kopie organizátorům**
(moved here, next to the e-mails it copies).

**Připojení na Google**: unchanged (folders, exports, mailbox). The "no sending mailbox" warning in Vstupenky gets
a link straight to it.

Nothing changes in the data — only where things are shown. Old links (`?tab=vstupenky`, `#tpl-…`) keep working.

## Layout: settings not centered (and later every page)

Yes — for an app with a left menu this is the 2026 norm (Linear, GitHub, Stripe, Notion settings): content starts
right next to the menu, so the eye always starts at the same place and wide screens don't leave a gap on both
sides. Two rules keep it readable:
- forms keep a comfortable width (about 720 px of inputs), they just don't float in the middle;
- tables and lists may use the full width.

Public pages (ticket page, registration form, parent portal) stay centered — they are single forms for visitors,
where centered is still right.

Today 56 admin pages use the same centered wrapper (`mx-auto max-w-…`), so "all pages" is one small change
per page, best done as one shared page wrapper: first Nastavení akce, then the rest in one go.
