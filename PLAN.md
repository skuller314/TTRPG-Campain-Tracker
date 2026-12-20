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

## Proposed v1.3: Maps and dungeons (not built yet)

### Goal
Navigate the wiki visually from uploaded maps, and run a dungeon from its own map with keyed
rooms (A, B, C… / 1, 2, 3…) whose text opens with a click. One feature: a dungeon is just a
Location whose map has keyed rooms.

### Scope for this version
- Upload map images (no drawing tools). Pan and zoom.
- **Entry pins**: link a spot on the map to a wiki entry (usually a Location). The pin shows the
  entry's name and stays readable at any zoom.
- **Keyed rooms**: a label (A, 3, …), an optional title and free text, stored *inside the map*.
  Rooms are not wiki entries: never searchable, never auto-linked to, never in lists.
- **Running a dungeon**: open the map, click a key, read its text in a side panel; a key list
  beside the map jumps between rooms. No room state (explored, looted…) is tracked.
- Room text **links outward**: names of wiki entries in it become clickable (detected when the
  map is committed, like other prose). The rooms roll up into their location, so a faction named
  in room C lists *the dungeon* under "Referenced by", never the room.
- Out of scope now, designed for later: showing who was where on a map in the date view.

### Data model
- New `maps` table. `MapDoc { id, locationId, name, imageId, width, height, pins[], refs[] }`.
  A location can own several maps (e.g. dungeon levels); the first is its main map.
- New `images` table holding the uploaded image as a Blob (kept out of the map record so lists
  load fast).
- Pins live on the map, not on the location, so one place can appear on several maps
  (a tavern on both the city map and the district map).
  - `{ id, kind: 'entry', x, y, entityId }`
  - `{ id, kind: 'key', x, y, label, title, text, refs[] }`
  - `x, y` are fractions of the image (0–1), so pins survive resizing and different screens.
- `MapDoc.refs` = union of the keyed rooms' refs, used for the dungeon's "Referenced by" roll-up.

### Screens
- **Location page**: a Map card with a thumbnail of each map, plus "+ Add map" (upload).
- **Map view** (`#/map/:id`):
  - Drag to pan, wheel / pinch / +− buttons to zoom, "fit" to reset.
  - Pin labels are counter-scaled so they keep a constant size on screen.
  - Clicking an entry pin opens a small card with the name, type and key facts, plus
    **Open page** and, if that place has its own map, **Open map** (drill down). Breadcrumb up
    to the parent location's map.
  - Clicking a key opens its text in the side panel, with entry names as links.
  - The key list (sorted A→Z / 1→n) sits beside the map; clicking one centres and opens it.
- **Map editor** (same screen, Edit mode): click to drop a pin, then choose *entry* (search) or
  *key* (label auto-increments: A, B, C… or 1, 2, 3… following the last one). Drag pins to move,
  × to delete. Uses the same autosaved draft model as everything else; Commit recomputes refs.
- The date view (read-only) can still open and browse maps; editing is blocked.

### Storage and backup
- Images can be large. On upload, offer to downscale anything over ~4000 px on its long side
  (keeps quality for zooming, cuts size a lot). Warn about very large files.
- JSON export embeds images as base64, so backups grow with maps. If that gets unwieldy, a later
  option is exporting a .zip (JSON + image files).

### Build order
1. Tables, image upload, Map card on location pages, map view with pan/zoom.
2. Entry pins: editor (place / move / delete), drafts, click card, drill-down and breadcrumb.
3. Keyed rooms: editor, side panel and key list, inline links in room text, Referenced-by roll-up.
4. Export/import with images, downscale-on-upload, tests and a browser walkthrough.

### Later (not in this version)
- Date-view layer: show the party or any NPC on maps at a chosen date, placed at their resolved
  location's pin (or the nearest ancestor location that has a pin). Possible because pins point
  at real entries and whereabouts are already derived.

### Open questions
1. Clicking an entry pin for a place that has its own map: show the small card with both
   choices (proposed), or jump straight into its map?
2. Several maps per location (dungeon levels, before/after a siege), or exactly one?
3. Downscale large uploads automatically, ask each time, or never?
4. Entry pins: any wiki entry (e.g. a monster lair as a character), or Locations only?
