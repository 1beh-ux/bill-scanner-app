# Organization fields on people: import, filter, send (proposal, 2026-11-29)

## Today
- "Člen rady PS 2027" already **is** an organization field (`clen_rady_ps_2027`, Ano/Ne, on the profile, hidden from parents). It's set for **17 people**, by hand.
- Missing:
  1. **Import into Lidé:** imports exist only per event (they write the profile of connected events). There is no "fill these profile fields for these people" import.
  2. **Filter in Lidé by a field:** the filters are member year, event, link, family and active. No filter by a field value.
  3. **Sending:** Lidé → Poslat offers only the portal link and the invitation, not your own templates.

## Proposal
1. **Pole → Import údajů do profilů** (people-data import; in the Pole section, so Lidé stays just the people database — owner, 2026-11-29):
   - Upload a Google Sheet or CSV.
   - Match each row to a person by **first name + surname + date of birth**. Without a date of birth, by name only, and only when it's unambiguous. Unmatched and ambiguous rows are listed; nothing is created silently.
   - Map columns to **organization fields** (any field, including a new one created on the spot, e.g. "Člen rady PS 2027", Ano/Ne). The same mapping UI as the event import.
   - A preview first: "17 osob: nastaví se Člen rady PS 2027 = Ano; 2 nenalezeno". Then Import.
   - Option "Vyčistit u ostatních" (clear for the others): set the field empty for people not in the file, for yearly lists like the council.
2. **Lidé → Filtr podle pole** (filter by field):
   - "+ Filtr" → choose a field → choose a value (Ano / Ne / an option / filled / empty).
   - Several filters combine with AND, e.g. Člen rady PS 2027 = Ano AND Oddíl = Dráčci.
   - Shown as chips above the list, remembered per browser.
   - A field can also be shown as a column ("Ve seznamu Členů" already exists).
3. **Poslat to the filtered people:**
   - "Vybrat všechny ve filtru" (select all in the filter) → Poslat.
   - Template: the portal link, the invitation, or **an own organization template**. Variables: the person's fields, the portal link, the organization. Calculated fields work too.
   - A preview for one real person, as today. Nothing goes out until Odeslat + confirm.
4. **Combining fields** for selection is the filter (AND). If you need OR later, e.g. "Rada OR Vedoucí", it would be a "saved group" — not now.

## Decisions (owner, 2026-11-29)
1. Matching without a date of birth: **yes, by name when unambiguous** (listed for a check).
2. "Vyčistit u ostatních": **an option per import.**
3. The import lives in **Pole**, not Lidé.
