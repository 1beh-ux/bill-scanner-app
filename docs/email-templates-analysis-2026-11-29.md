# E-mail templates: analysis and proposal (2026-11-29)

Status: **analysis + proposal only, no code.**

## 1. What e-mails the app sends

| Group | Template (purpose key) | Sent from | Edited at |
|---|---|---|---|
| **Free / own** | Prázdný e-mail (`participant_open_email`) | Účastníci → Poslat e-mail | — (typed each time) |
| | Own templates (`custom_…`, e.g. "Kompletní registrace") | Poslat e-mail, automatic rules | Šablony e-mailů (organization) or Pošta (event only) |
| **Portal** | Odkaz do portálu (`portal_link`) | Lidé → Poslat odkaz | Šablony → Šablony e-mailů (organization only) |
| | Pozvánka do portálu (`portal_invitation`) | Lidé → Poslat odkaz | organization only |
| **Registration** | Přijetí přihlášky (`registration_acceptance`): events without the portal | Účastníci → Přijmout a odeslat | organization + event |
| | Přijetí – portál (`registration_acceptance_portal`): portal events, members | the same | organization + event |
| | Přijetí – vlastní stránka (`registration_acceptance_page`): portal events, non-members | the same | organization + event |
| | Nabídka členství (`membership_offer`) | Účastníci → Nabídnout členství | organization + event |
| **Documents** | Stav dokumentů (`mail_helper_bulk_status_update`) | Účastníci → Dokumenty | organization + event |
| | Stav dokumentů s odkazem (`…_link`): portal events | the same | organization + event |
| **Health** | Zdravotní souhrn pro rodiče (`parent_health_summary`) | Zdraví → Poslat souhrny | organization + event |
| **Pošta** | Odpověď (`mail_helper_reply`), body only | Pošta → reply | organization + event |
| **Public event** | Objednávka, Vstupenky, Zrušení, Stránka vstupenky (`ticket_*`) | automatically (orders) | Veřejná akce settings (event) |
| **Automation** | Automatic e-mails (any template) + CC copy / short notice | the engine (after acceptance, payment, documents) | Nastavení akce → Pošta → Automatizace |

**How a template is chosen:** the event's own copy (`EventEmailTemplate`) if there is one, else the organization's (`EmailTemplate`), else the app default. Portal events automatically use the "portal" variants (`eventTemplateKey`).

**One editor component** (`EmailTemplateAdmin`) is used for all of them:
- subject and body (Markdown)
- variables
- "Různý text podle podmínky" (two versions by a condition)
- attachments (acceptance: synchronised with the documents' "automaticky přikládat")
- preview with a real participant
- per-template CC choice (event)

## 2. Where they're edited today (pages)

1. **Šablony → Šablony e-mailů** (organization): every kind in `EMAIL_KINDS` order plus own templates, **all expanded on one long page**.
2. **Nastavení akce → Pošta** (event):
   - Automatizace (rules, CC) on top.
   - Then every kind this event uses, either with its own editor or "uses the organization's, edit there".
   - Then own templates.
   - **This is the extremely long page.** In Registrace 2027: about 8 full editors one under another.
3. **Veřejná akce settings:** the 4 ticket templates (public events only).
4. **Sending pages:**
   - Poslat e-mail, which has a sub-menu by kind (`EMAIL_KINDS`)
   - Lidé → Poslat odkaz (only the portal link and the invitation)
   - Zdraví → Poslat souhrny
   - Dokumenty → status

## 3. Problems

1. **Length:** every editor is fully open, with its variables list, preview, attachments and conditions, on one page.
2. **No overview:** you can't see at a glance which templates the event has its *own* copy of, which use the organization's, which are used by automation, or which were sent recently.
3. **Two places, same template:** an organization template and an event copy look the same. "Is this the event's copy or the organization's?" is a small line of text.
4. **Lidé can't send own templates:** only the portal link and the invitation. This is needed for "send to Člen rady PS 2027" (see the people-fields proposal).
5. **Variables differ by context** (people vs participants vs tickets) and that isn't explained in one place.
6. **No "sent with this template" history** next to the template (only logs per person / participant).

## 4. Proposal

### 4.1 One "Pošta" layout: a list with a sub-menu, one editor at a time
```
Nastavení akce → Pošta
┌ Sub-menu ─────────────┐┌ Přijetí přihlášky – portál ──────────────── vlastní kopie akce · [Vrátit na šablonu organizace] ┐
│ Automatizace       3  ││ Předmět …                                                                                       │
│ ─ Registrace          ││ Text … (Různý text podle podmínky)                                                              │
│   Přijetí – portál ●  ││ Přílohy · Kopie (CC) · Náhled pro: [Ema N. ▾]                                                   │
│   Přijetí – stránka   ││                                                                                                 │
│   Nabídka členství    ││ Používá se: ručně (Přijmout a odeslat) · automaticky: pravidlo „přijato" · naposledy 28. 11.   │
│ ─ Dokumenty           │└─────────────────────────────────────────────────────────────────────────────────────────────────┘
│   Stav dokumentů      │
│ ─ Zdraví · Pošta      │
│ ─ Vlastní šablony  2  │
│   + Nová šablona      │
└───────────────────────┘
● = the event's own copy   (no dot = uses the organization's)
```
- **Sub-menu by type** (the same groups as the table above). Only the picked template is open. The URL remembers it (`?sablona=…`), so a link can point to it.
- **Badge** next to each: own copy ● / organization's / not used in this event (greyed).
- **Header of the open template:**
  - where it comes from, with "Vrátit na šablonu organizace" (back to the organization's) or "Vytvořit vlastní kopii pro akci" (make an event copy)
  - **where it's used**: manual send page, automation rules, CC
  - when it was last sent and how many times
- The **Automatizace** item opens the rules and CC there instead of on top of every page.

### 4.2 The same layout in Šablony → Šablony e-mailů (organization)
- The same sub-menu, without the "event copy" badge. Instead: "N akcí má vlastní kopii" (how many events have their own copy), with links.

### 4.3 Lidé can send own templates
- Lidé → Poslat: the template picker offers **Odkaz do portálu, Pozvánka, and the organization's own templates**.
- The variables are the person's (profile fields, portal link). Event-only variables aren't available and are hidden in the picker.

### 4.4 Variables: one explanation
- A "Proměnné" (variables) drawer in the editor, grouped by person / guardian / event / payment / documents / conditions. Each variable shows an example value for the picked person. Variables that can't work in this template's context are greyed.

### Order of work (proposal)
1. Sub-menu + one-open-editor in Pošta and in Šablony e-mailů (a big win, low risk: the editor component stays the same).
2. Header with "where used / last sent".
3. Own templates from Lidé (together with the people-fields filter).
4. Variables drawer.
