# Person views: analysis and redesign proposal (2026-11-29)

Status: **analysis + proposal only, no code**. A design to look at and edit: see "Design" at the end.

## 1. What exists today: 6 views of one person

| # | View | Where | Who opens it | Who edits | What it is about |
|---|---|---|---|---|---|
| A | **Profil osoby** (Lidé) | `/children/[id]` | organization admin only | organization admin | the person in the organization: profile, guardians, all registrations, portal link, documents, e-mails sent |
| B | **Detail účastníka** | `/events/[id]/participants/[pid]` | anyone with Účastníci, Zdraví or Pošta access in the event | the same; health fields need Zdraví | one registration in one event: name, guardians, documents, event fields, health notes, price category |
| C | **Zdraví – detail** | `/events/[id]/health/participants/[pid]` | Zdraví access | Zdraví access | health only: notes, medicines reported, medicine plans, incidents, guardians, health fields |
| D | **Rodičovský portál** | `/p/[token]` (family or person link) | the parents (link + date of birth) | parents: fields set to "upravuje" / "schvaluje" | the parents' view: profile, events to register for, registrations (status, payment, documents) |
| E | **Stránka účastníka** | `/u/[token]` | a participant who isn't in Lidé | the same, only "Doplňte údaje" | one registration card only, no profile |
| F | **Pošta / Dospělí na akci** | Pošta panel, `/events/[id]/adults` | Pošta / Účastníci | — | small summaries for their own job (mail matching, who is at the event when) |

### A. Profil osoby (Lidé)
- **Layout:** fixed, two columns, no reordering.
  - **Left:** profile (first name, surname, date of birth, then "Základní" fields, then "Podrobné" fields) and guardians.
  - **Right:** the portal link (copy, new link, now "Zobrazit jako rodič"), registrations, documents, e-mails sent, pending changes. Then "Smazat osobu".
- **Categories:** only Základní / Podrobné, by the field's *level*. The organization's own portal sections ("Podrobné údaje – zdravotní" …) are **not** used here.
- **Fields shown:** every organization field for the person's audience (child/adult), plus any field that has a value.
- **Editing:** one form with one Save. Each field has a badge for its portal access (upravuje / schvaluje / vidí). Calculated fields are read-only with ƒ.
- **Not shown:** answers stored only in a registration (event-only fields), health notes, payments.

### B. Detail účastníka (event)
- **Layout:** configurable per event, via "Upravit rozvržení" on the page itself. It's stored in `Event.participantLayout.detail`.
  - Two columns.
  - Sections: Základní, Zástupci (an adult's own contact), Dokumenty, Pole akce, Zdravotní poznámky.
  - Fields can be dragged between sections, sections can be renamed, hidden and moved.
  - Folding a section is remembered per browser.
- **Who can change the layout:** anyone who can open the page (Zdraví access for the health part). It changes the layout **for everybody** in that event.
- **Fields shown:** the event's fields (Pole akce), whatever their surface settings.
- **Where values go:** organization fields are stored on the person's profile; event-only fields go into the registration (`field-write-targets.ts`). The page looks the same for both, so you can't see where a value lives.
- **Extras:** price category, membership "Ano (potvrzeno <rok>)", acceptance, delete.

### C. Zdraví – detail
- **Layout:** its own editable layout (`participantLayout.health`). Sections: notes, medicines reported, medicine plans, incidents, guardians, fields.
- **Purpose:** a working page for the health staff. Plans and incidents exist only here.

### D. Rodičovský portál
- **Influenced view:** what parents see depends on each field's **portal access** (hidden / sees / edits / approves), **audience** (child / adult / both), **level** (basic / detailed) and **section** (Základní, Podrobné, the organization's own sections). The order comes from *Pole → Portál → pořadí polí*.
- **Profile:**
  - Fields the parent edits are saved straight away.
  - Fields that need approval wait in "Ke kontrole" (pending changes in Lidé).
  - Calculated fields are read-only with ƒ.
- **Registration card:** its sections (event, status, category, documents, re-send, payment, fields) can be ordered per event (`participantLayout.portal`).
- **Since today:** the admin can open "Zobrazit jako rodič", a read-only preview.

### E. Stránka účastníka (`/u/`)
- A single registration card for someone without a profile. The same building blocks as D.

## 2. Problems

1. **One person, several truths.** A has profile values. B mixes profile values and registration-only answers without saying which is which. Health and payments are spread over B, C and D.
2. **Different categories everywhere.**
   - A: Základní / Podrobné.
   - B: the event's own layout sections.
   - C: health sections.
   - D: the organization's portal sections.
   - Exports and the Fields Manager: Základní / Podrobné / own sections / Zástupci / Vypočtená.
3. **Who arranges what is unclear.**
   - B's layout is changed by anyone with access, for everyone.
   - A can't be arranged at all.
   - D is arranged in Pole → Portál.
4. **"Is this used in this event?"** isn't visible. B shows every event field, A shows every organization field, and nothing says which ones the event asks on its form, puts in documents, exports, or needs.
5. **Missing in A:** event answers, payment status, document status per event, health (for those allowed to see it).
6. **Navigation:** A ↔ B ↔ C means jumping between pages. There is no "this person in event X" switch.

## 3. Use cases

| Who | Wants to | Today |
|---|---|---|
| Admin | check everything about one person (member year, payment, documents, contacts) | A + B for each event |
| Admin | prepare an event: what's missing for this person here | B, with no "missing / used" hints |
| Leader (Účastníci) | find a phone number or allergy quickly at the event | B or C |
| Health staff | notes, medicines, incidents | C |
| Admin | fix a wrong value the parent entered | A or B (it ends up on the profile) |
| Admin | see what the parents see | D (preview, since today) |
| Admin | approve a parent's change | Lidé → Ke kontrole |
| Parent | update data, register, pay, upload | D |

## 4. Proposal: one **Osoba** page with an event context

**One page per person** shows everything we know, grouped **the same way as everywhere else** (Základní / Podrobné / the organization's own sections / Zástupci / Vypočtená / Pole akce), with a **context switch** at the top.

```
┌ Ema Nováková · 9 let · dítě · rodina Novákovi · ● Člen 2027 ───────────── [Zobrazit jako rodič] [⋯] ┐
│ Kontext: ( Vše o osobě ) ( Registrace 2027 ✓ přijatá ) ( Tábor 2027 · čeká )                          │
├──────────────────────────────────────────────┬───────────────────────────────────────────────────────┤
│ ZÁKLADNÍ                    ✎                │ REGISTRACE 2027 (vybraný kontext)                      │
│  Jméno, Příjmení, Datum narození              │  Stav: přijatá · Kategorie: člen · Cena 3 000 Kč       │
│  Oddíl ●  Pohlaví ●  Věk ƒ 9 ●               │  Platba: zaplaceno 12. 11. · VS 2701…                  │
│ ZÁSTUPCI                    ✎                │  Dokumenty: Přihláška ✓ · Bezinfekčnost ✗ chybí        │
│  1 Jana Nováková · matka · e-mail · tel      │  Odpovědi jen pro tuto akci: Doprava: autobus          │
│ PODROBNÉ – ZDRAVOTNÍ        ✎  (Zdraví)      │ OSTATNÍ AKCE                                            │
│  Alergie ●  Léky                              │  Tábor 2027 · čeká · nezaplaceno                       │
│ PODROBNÉ – OSTATNÍ                           │  Podzim 2026 · ukončená                                │
│  Plavec ○  Souhlas s focením ●               │ KOMUNIKACE · DOKUMENTY OSOBY · ZMĚNY KE SCHVÁLENÍ     │
└──────────────────────────────────────────────┴───────────────────────────────────────────────────────┘
● used in the selected event (asked / in documents / exported / required)   ○ not used   ƒ calculated
```

- **Context "Vše o osobě":** the organization view, today's A plus all registrations.
- **Context = an event:**
  - Fields used by the event are highlighted ●, the others are dimmed (still visible).
  - Fields that are required but **missing** get an amber frame (like the portal).
  - The right column shows that registration: status, price, payment, documents, answers that belong only to that event.
- **Each value shows where it lives:**
  - A small "profil" or "jen tato akce" mark.
  - The portal access badge.
  - ƒ for calculated fields (read-only, with the hover).
- **Editing:**
  - ✎ per section (inline): the section turns into inputs, then Uložit / Zrušit.
  - Permissions: health sections need Zdraví access, and organization fields can be changed by anyone with Účastníci access in an event where the person is registered.
  - A change says where it's stored ("uloží se do profilu – platí pro všechny akce").
- **Health:** the "Podrobné – zdravotní" sections appear for those with Zdraví access. Plans and incidents stay as the Zdraví *working page* (C), reachable from a tab "Zdraví" on the same page.
- **Order and sections:** **one** configuration, the organization's sections and order (Pole → Portál). It drives both the Osoba page and the portal, so admins see the person in the order parents do. An event can still choose which sections it shows to its leaders. It wouldn't be a separate layout for each page.
- **Participant detail (B)** becomes this page opened with the event context preselected (`/lide/<id>?akce=<eventId>`). Event-only tools go in the context column: accept, price category, re-send.
- **People without a profile** (registrations not in Lidé): the same page, with only the event context and a strip "Není v Lidech – Propojit s osobou".
- **The parent portal (D)** stays a separate page, because it's for parents. It uses the same sections, order and badges, and the admin's "Zobrazit jako rodič" opens it read-only.

### What would go away
- Today's separate A layout and B's per-event "Upravit rozvržení" for fields: replaced by the one section configuration.
- The mismatch of categories between pages.

### Open questions
1. Who may edit organization fields from an event context: Účastníci access, or only admins? Proposal: Účastníci for fields that event uses, admin for the rest.
2. Keep B's per-event section layout at all? Proposal: keep only "which sections to show in this event" (hide/show), not a full separate layout.
3. Health: inside the page (sections) plus the separate working page C for plans and incidents? Proposal: yes.

## 5. Design
An editable design mock (Claude Design) with the views side by side:
1. Osoba – "Vše o osobě"
2. Osoba – event context (Registrace 2027) with ● / ○ / missing
3. Section editing (inline)
4. The parent portal (the same sections)
