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

## v1.1 additions
- **Drafts**: one autosaved draft per entry in a separate table (never searched, linked, or
  replayed). Editing a committed entry drafts a copy; the committed version stays live.
- **Carriers**: a location field may point at a place or at a group/character/item. The real
  place is resolved by following the chain; one group move moves members and their items.
  Loops are flagged as conflicts. Location history records indirect moves.
- **As-of view**: global date picker; derivation is cut off at the end of that day; read-only.
- Pronouns on characters. Chip removal only via its ×. Data migration v1 → v2.

## v1.2 Threads (story layer)
- Timeline summaries are stored as paragraph **blocks** with stable ids (older entries split on
  blank lines when read). A block tagged with threads is a **beat**; `known` is a single label on
  the block, defaulting to known for sessions and unknown for events. No dated discovery.
- **Threads** (own table): title, premise, starting status, starting sides (entry + motivation).
- **Thread changes** in timeline entries: status, add/remove side, side motivation — replayed with
  conflicts like other changes, so the as-of view shows motivations at that time.
- Thread page: beats in in-world order grouped by entry, players' view (known beats only),
  sides with motivation history, involved entries from per-block references, staleness.
- Wiki pages: Threads box (side + current motivation, or named in beats). Search finds threads.

## 5.5e defaults (editable)
- Character: Species, Class, Pronouns, Role (static); Life, Location (place or group), Factions (multi), Attitude (tracked).
- Location: parent (hierarchy); Controlled by (tracked).
- Faction, Item (Owner static; Location = place, character, group or container), Group (Location).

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
