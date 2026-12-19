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

---

# Whole Nastavení akce, all event types (proposal 2026-12-19, part 2)

## Today, all sections (shown depending on type and modules)

| Section today | Contents | Camp / event | Členství | Vstupenky |
|---|---|---|---|---|
| Akce | name, dates, test · Členství card · **Moduly** · **Přihlášky** (deadline + Dotazník) | ✓ | ✓ | ✓ (no Přihlášky) |
| Vstupenky | types/limits/place · platba + nezaplacené · portál · kopie · vchod | – | – | ✓ |
| Platba a účet | prices (+ special rules) · VS · QR · Dokument platby · Fio check | ✓ | ✓ | – |
| Portál rodičů | **Registrace a členství** (type, connected, who links to Lidé, odpojit) · Portál (offer, kdo se může přihlásit, automatické přijetí) · Karta přihlášky | ✓ | ✓ | – |
| Veřejná přihláška | page (on/off, address, title, text, audience) · Vzhled · Texty | ✓ | ✓ | ✓ |
| Přístup | users' access, people group | ✓ | ✓ | ✓ |
| Připojení na Google | Drive folders · Exporty do tabulek · Odesílatel e-mailů | ✓ | ✓ | ✓ |
| Rozpočet | categories + budgets | ✓ | ✓ | ✓ |
| Proměnné (sloupce) | the event's own fields | ✓ | ✓ | – |
| Zdraví | notes, meds + výdej, times, situations | ✓ | – | – |
| Pošta | Automatizace (rules, CC, invitation reminder) · templates by group · Vstupenky · vlastní · Schránka (label, sync) | ✓ | ✓ | ✓ |
| Sledované dokumenty | document types | ✓ | ✓ | – |
| Plánování / Kuchyně / Vyúčtování | their settings | by module | by module | by module |

## What's wrong across types

1. **A flat list of up to 15 sections, in no visible order** — setup, people, money and operations are mixed.
2. **Akce holds three unrelated things**: the event itself, the module switches, and the camp's deadline + Dotazník.
3. **"Portál rodičů" holds the event's whole registration setup** (type, connection to registration, linking to Lidé),
   not just the portal. Who may register and auto-accept are about registration, not the portal.
4. **The registration deadline is in Akce, the ticket sales end in Vstupenky** — the same idea in two places.
5. **Unclear names**: "Proměnné (sloupce)" (= the event's fields), "Rozpočet" (= categories + budgets),
   "Veřejná přihláška" for a ticket page.
6. **Mailbox split**: the sender is in Připojení, the label + sync in Pošta → Schránka.

## Proposal: one structure for every type, grouped like the Pošta / Vstupenky sub-menus

The left list gets **group headings** (same style as the sub-menus). A type only shows what it uses.

**ZÁKLAD**
- **Akce** — name, dates, place, test event, (Členství card for membership)
- **Moduly** — the module switches (own item, out of Akce)
- **Přístup** — users, people group

**PŘIHLAŠOVÁNÍ** (camp, členství) / **PRODEJ** (vstupenky)
- **Přihlášky** *(camp, členství)* — type + connection to registration + linking to Lidé + odpojit; **deadline**;
  kdo se může přihlásit; automatické přijetí; Dotazník
- **Vstupenky** *(vstupenky)* — Druhy a ceny · Limity a termín (sales end) · Otázky ve formuláři
- **Portál rodičů** — the offer in the portal + Karta přihlášky (camp) / short info (vstupenky)
- **Veřejná stránka** — Stránka · Vzhled · Texty (sub-menu)

**ÚČASTNÍCI** *(camp, členství)*
- **Pole akce** (was Proměnné) — the event's own fields
- **Dokumenty** — the tracked documents
- **Zdraví** *(module)* — notes, meds, times, situations

**PLATBY**
- **Ceny** *(camp, členství)* — prices + special rules
- **Platba a kontrola** — account, VS, QR, Dokument platby (camp) · Fio check · Nezaplacené objednávky (vstupenky)

**KOMUNIKACE**
- **Pošta** — Automatizace · templates (incl. Vstupenky + Kopie organizátorům) · vlastní · Schránka
  (sender + label + sync together)

**PROVOZ** *(by module)*
- **U vchodu** *(vstupenky)* · **Plánování** · **Kuchyně**

**PENÍZE TÝMU**
- **Kategorie a rozpočty** (was Rozpočet) · **Vyúčtování** *(module)*

**PROPOJENÍ**
- **Google Drive a exporty** — folders, Exporty do tabulek (the sender moves to Pošta → Schránka)

### What a type sees

| | Camp / event | Členství | Vstupenky |
|---|---|---|---|
| Základ | Akce, Moduly, Přístup | same | same |
| Přihlašování / Prodej | Přihlášky, Portál, Veřejná stránka | same | Vstupenky, Portál, Veřejná stránka |
| Účastníci | Pole akce, Dokumenty, Zdraví | Pole akce, Dokumenty | – |
| Platby | Ceny, Platba a kontrola | same | Platba a kontrola |
| Komunikace | Pošta | Pošta | Pošta |
| Provoz | Plánování, Kuchyně | – | U vchodu (+ modules) |
| Peníze týmu | Kategorie a rozpočty, Vyúčtování | same | same |
| Propojení | Google Drive a exporty | same | same |

### Rules kept
- Nothing changes in the data; only where things are shown.
- Old links (`?tab=…`, `#tpl-…`) keep working (mapped to the new items).
- The setup checklist on Akce points to the new items.
- Pages start on the left next to the menu (forms ~720 px, tables full width).
