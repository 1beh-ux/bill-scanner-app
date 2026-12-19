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

---

# Part 3 (2026-12-19, after the owner's review of staging): two-level menu + full-width layout

## Menu: two levels
- **Main menu (left, always visible)** = only the 8 groups, styled clearly as the main level: bigger text, an icon,
  bold when open. Clicking a group opens its page.
- **Group page** = its own sub-menu (the same look as today's Vstupenky sub-menu) + the content of the picked item.
  Items that today have their own sub-menu (Vstupenky, Veřejná stránka, Pošta, Platba…) become **headings inside the
  group's sub-menu** — never three levels.
- Mobile / narrow: main menu = a select at the top; the sub-menu = a second select under it.

## Full structure

**1 · Základní nastavení**
- Akce (name, dates, place, test event; Členství card)
- Moduly
- Přístup

**2a · Přihlašování** (camp / event, Členství)
- *Přihlášky*: Typ a propojení s Lidmi · Termín a dotazník
- *Portál rodičů*: Nabídka v portálu (otevřeno, kdo se může přihlásit, automatické přijetí) · Karta přihlášky
- *Veřejná stránka*: Stránka · Vzhled · Texty

**2b · Prodej** (vstupenky)
- *Vstupenky*: Druhy a ceny · Limity a termín · Otázky ve formuláři
- *Portál rodičů*: Nabídka vstupenek v portálu
- *Veřejná stránka*: Stránka · Vzhled · Texty

**3 · Účastníci** (camp / event, Členství)
- Pole akce (summary → Pole)
- Sledované dokumenty
- *Zdraví* (module): Zdravotní poznámky · Léky a výdej · Katalog léků · Časy podání · Situace

**4 · Platby**
- camp / Členství: Cena a účet · Variabilní symbol · QR platba · Potvrzení a kontrola plateb · Zvláštní ceny
- vstupenky: Účet a kontrola plateb · Nezaplacené objednávky

**5 · Komunikace** (= Pošta's sub-menu, unchanged inside)
- *Automatizace*: Automatické e-maily · Kopie podle pole · Připomínka pozvaným
- *E-maily* by group (Portál · Přihlášky · Dokumenty · Zdraví · Pošta) / *Vstupenky* (Po objednání · Připomínka
  platby · Vstupenky · Zrušení · Vstupenka PDF · Kopie organizátorům)
- Vlastní šablony
- Schránka (odesílatel, štítek, synchronizace)

**6 · Provoz** (by module)
- U vchodu (vstupenky)
- *Plánování*: Nastavení plánu · Hlavní kategorie · Vedlejší kategorie · Místa · Vedoucí · Šablony dnů
- Kuchyně

**7 · Peníze a rozpočty**
- Kategorie a rozpočty
- Vyúčtování (Pokladník, kam se platí, texty)

**8 · Propojení**
- Google Drive
- Exporty do tabulek

## Layout: full width, readable
- Page wrapper: **full width** of the screen next to the app menu (no max width), padding 16 px on phones, 32 px on
  desktop.
- **Lists and tables** (Účastníci, Lidé, Objednávky, Účtenky, Banka, Zdraví…): use the whole width; columns scroll
  sideways on small screens as today.
- **Settings and forms**: the form keeps a readable width (inputs ~720 px), but where a page has several independent
  boxes they sit **side by side** on wide screens (two columns from ~1400 px, e.g. Cena a účet | Variabilní symbol),
  one column below that.
- **Compose / detail pages** (e-mail, person, order): main column + side column (preview, history) on wide screens,
  stacked on phones.
- Public pages (ticket page, registration form, portal) and the door scanner stay centered.
