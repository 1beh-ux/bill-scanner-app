# One person view – the engine (2026-11-30, owner-approved direction)

One page shows a person. **What** it shows and **what can be done** depends only on the *context*. One engine
(`src/lib/person-view.ts`) decides that from the organization's settings plus an event's override.

## Contexts
| Context | Opened from | Shows by default |
|---|---|---|
| `org` (Vše o osobě) | Lidé | everything about the person: all profile fields (incl. empty ones, marked "not needed" or "needed by <event>"), guardians, all events, communication, permanent documents, changes from parents; event chips switch to an event's view of the person |
| `event` (Detail v akci) | Účastníci list | the registration (status, acceptance, price category, payment, documents), the fields this event uses (missing ones amber), event-only answers, guardians, health notes |
| `health` (Zdraví) | Zdraví list | health notes, questions to parents (`ParentQuestions`), medicines from the form, medicine plan (`MedPlansEditor`), health diary (`IncidentFormModal` / `IncidentDetailModal` – situation templates + silhouette), guardians, diet, the health fields |
| `custom:<id>` | an event's or the organization's own view (e.g. "Kuchyně") | what its settings enable |
| portal | the parent portal | the same grouping + "missing – <event> needs it"; visibility = each field's portal access |

## Settings
`Organization.personViews` (defaults per context + custom contexts) and `Event.personViews` (override + the event's
own custom contexts), the same shape:
`{ [context]: { label?, base?, hiddenBlocks: string[], hiddenFields: string[], disabledFunctions: string[] } }`.
Missing = the built-in defaults above. Merge: built-in ← organization ← event.

Blocks: `group:<basic|detailed|s:<section>|internal>`, `guardians`, `registration`, `eventAnswers`, `healthNotes`,
`parentQuestions`, `medsReported`, `medPlans`, `incidents`, `diet`, `allEvents`, `communication`, `personDocuments`,
`changes`, `unused` (profile fields the event doesn't use).
Functions: `editProfile`, `editGuardians`, `accept`, `priceCategory`, `documents`, `incidents`, `medPlans`,
`sendSummary`, `portalPreview`, `sendLink`, `deletePerson`, `deleteRegistration`, `reorder`.
Module access still applies on top (health blocks need Zdraví, editing needs Účastníci; organization fields not used
by the event: admin only – owner decision 2026-11-29).

## Order
One order for everything: the organization's field order and sections (`portalSortOrder`, `profileSection`) – what
parents see. Reordering (drag fields / sections, move a field to another section) is on the Osoba page in the `org`
context (admin), saved to the field settings.

## People without a Lidé profile
The same page, only the event / health context, a strip "Není v Lidech – Propojit s osobou".
