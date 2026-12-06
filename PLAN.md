# Campaign Tracker — v1 Plan (Wiki + Timeline)

## Goal
A GM tool for running a D&D 5.5e campaign, focused on interconnectedness and
getting to useful information quickly at the table.

- **Part 1 — Wiki:** free-form entries (characters, locations, factions, items, groups…).
- **Part 2 — Timeline:** dated entries (sessions or GM-written events) carrying
  structured status changes that drive each entry's tracked state.
- **Part 3 — Lookup/queries:** deferred. The data model (append-only, dated,
  sourced changes) is designed so point-in-time and history queries are possible later.

## Tech
Local-first single-page app: TypeScript + React + Vite, IndexedDB via Dexie.
No server or account. Single device. JSON export/import for backup and moving devices.
Players never see it, so there is no secret/GM-only layer.

## Data model
- **Entity types** with fields. Each field is:
  - *static* (set on the wiki page) or *tracked* (changed only via timeline changes,
    with an initial/baseline value set on the wiki page);
  - value kind: `choice` (option list), `ref` (link to an entry of a given type), or `text`;
  - *single* or *multi* valued (e.g. a character can belong to several factions).
- **Entries**: name, type, aliases, prose, static values, baseline tracked values,
  optional parent (for hierarchical types like Location), stored references.
- **Timeline entries**: kind (Session | Event), optional session name, required
  in-world date, required summary, ordered list of changes, manual order within a day.
- **Changes**: entry + field + op.
  - single fields: `set` with recorded `from` and `to`;
  - multi fields: `add` / `remove` a value.
  - A written value instead of a listed option is allowed, used for that change only.
- **Calendar**: months (name, days, optional "intercalary" flag for festival days),
  weekday names, era label. Dates stored as y/m/d; ordinal computed on the fly.

## Behaviour
- **Auto-references** computed only when prose is saved (wiki prose and timeline
  summaries). Case-insensitive whole-word match on entry *names* (not aliases),
  longest match first. No retroactive re-linking. References are stored by id,
  so renames don't break them. Each page shows **References** and **Referenced by**.
- **Location hierarchy** via parent; breadcrumb + child tree. "Present here"
  lists entries currently located here, **recursively including sub-locations**.
- **Current state** + **history** panel per tracked field, linking to timeline entries.
- **Connections**: every entry whose current tracked ref fields point here
  (faction members, holders, etc.).
- **Change flow**: + Change → search entry → pick tracked field → `from`
  auto-filled as of the timeline entry's position → pick "changed to" from valid
  options or type a one-off value.
- **Conflicts**: a change is flagged when its recorded `from` no longer matches the
  state derived from everything *before* it (or an add/remove no longer makes sense).
  Shown as a quiet badge; "re-sync" fixes the recorded `from`.
- **Global search** (Ctrl/Cmd+K or /): case-insensitive substring match on names and
  aliases, prefix matches first. No fuzzy matching.

## 5.5e defaults (editable)
- Character: Race, Class (static); Life, Location, Factions (multi), Group, Attitude (tracked).
- Location: parent (hierarchy); Controlled by (tracked).
- Faction, Item (Holder, Location tracked), Group.

## Build order
1. Scaffold, DB, JSON export/import
2. Calendar settings + date picker
3. Types/fields editor + 5.5e defaults
4. Wiki pages, reference detection, location tree
5. Timeline entries + change flow
6. Derived state, history, connections, recursive presence
7. Conflict detection + badges
8. Global search

## Verification
- Unit tests (vitest): derivation as-of, conflicts, reference detector, calendar math.
- Browser walkthrough with Playwright of a backdated-conflict scenario.
