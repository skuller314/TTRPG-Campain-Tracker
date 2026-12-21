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
  in-world date, required summary (stored only as paragraph blocks, each with its own
  references), ordered list of changes and thread changes, manual order within a day.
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
- Timeline summaries are stored as paragraph **blocks** with stable ids (since data v3 the only
  copy of the text; older entries were split on blank lines by the upgrade). A block tagged with threads is a **beat**; `known` is a single label on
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

## Cleanup before v1.3 (data v3)
- Summaries and references are stored once, as paragraphs. The upgrade (on startup and on import)
  splits old summaries and keeps only the references that were saved: nothing is linked
  retroactively; a saved reference no paragraph names any more stays on the first paragraph.
- The three editors share one close step (commit / discard / delete + remove the draft) and one
  row of buttons. One replay function gives the state just before any change in a draft.

## v1.3: Maps and dungeons (built)

### Goal
Navigate the wiki visually from uploaded maps, and run a dungeon from its own map with keyed
rooms (A, B, C… / 1, 2, 3…) whose text opens with a click. One feature: a dungeon is just a
Location whose map has keyed rooms.

### Decisions
1. **One map per location.** Levels and sub-areas are child locations, each with its own map,
   pinned on the parent's map.
2. **Clicking a location pin opens that location's page.** No pop-up card. To go deeper, use the
   Map card on that page.
3. **Pins point at Locations only.** A lair or a faction's base is a place, so it gets a Location
   entry. Every pin is a place someone can be in.
4. **Images are kept exactly as uploaded.** No resizing, no re-encoding, no compression.
5. **Backups are .zip files**: the JSON plus the original image files side by side.

### Scope for this version
- Upload a map image for a location (no drawing tools). Pan and zoom.
- **Location pins**: a spot on the map linked to a Location entry. The pin shows the name and
  stays readable at any zoom.
- **Keyed rooms**: a label (A, 3, …), an optional title and free text, stored *inside the map*.
  Rooms are not wiki entries: never searchable, never auto-linked to, never in lists.
- **Running a dungeon**: click a key and its text opens in a side panel; a key list beside the
  map jumps between rooms. No room state (explored, looted…) is tracked.
- Room text **links outward**: names of wiki entries in it become clickable (detected when the
  map is committed, like other prose). Rooms roll up into their location, so a faction named in
  room C lists *the dungeon* under "Referenced by", never the room.
- Out of scope now, designed for later: showing who was where on a map in the date view.

### Data model
- New `maps` table: `MapDoc { id, locationId (unique), pins[] }`. Its own id, so a location's wiki
  draft and its map draft never share a draft id.
- New `images` table (id = the map's id): the uploaded file as a Blob, byte-for-byte, with its
  original name, type, width and height. Replacing the image keeps the pins.
- Pins live on the map, so one place can appear on several maps (a tavern on both the city map
  and the district map).
  - `{ id, kind: 'place', x, y, entityId }`: entityId must be a Location.
  - `{ id, kind: 'key', x, y, label, title, text, refs[] }`
  - `x, y` are fractions of the image (0–1).
- The rooms' refs are unioned when needed (not stored) for the "Referenced by" roll-up.

### Screens
- **Location page**: a Map card with a thumbnail and "Open map", or "+ Add map" (upload). Also
  "Replace image" (pins stay where they are) and "Remove map".
- **Map view** (`#/map/:locationId`, editor at `#/map/:locationId/edit`):
  - Drag to pan, wheel / pinch / +− buttons to zoom, "Fit" to reset. Labels keep their size on
    screen.
  - Clicking a location pin opens its page. Clicking a key opens its text in the side panel,
    with entry names as links. Breadcrumb up to the parent location's map.
- **Editor**: click to drop a pin, then choose *key* or *place* (Location search)
  (label auto-increments: A, B, C… or 1, 2, 3… following the last one). Drag pins to move, × to
  delete. Uses the same autosaved drafts as everything else; Commit recomputes refs.
- The date view (read-only) can still browse maps; editing is blocked.

### Storage and backup
- Images are stored untouched in the browser's IndexedDB.
- On first map upload, the app asks the browser to keep the site's storage persistent, so it
  isn't cleared when the disk fills up. (Browsers may say no; the app shows which it was.)
- **Export** produces `campaign-YYYY-MM-DD.zip`: `campaign.json` plus `images/<id>.<ext>`, the
  original files. Uses a small zip library (fflate); images are stored, not recompressed.
  Export format version 5.
- **Import** accepts the new .zip and the older plain .json backups, which have no maps.
- With maps, exports matter more: they are the only backup outside the browser.

### Build order
1. Tables, image upload, Map card on location pages, map view with pan/zoom.
2. Location pins: edit mode (place / move / delete), drafts, click-through, breadcrumb.
3. Keyed rooms: edit mode, side panel and key list, inline links in room text, Referenced-by
   roll-up.
4. Zip export/import, persistent storage request, tests and a browser walkthrough.

### Later (not in this version)
- Date-view layer: show the party or any NPC on maps at a chosen date, placed at their resolved
  location's pin (or the nearest ancestor that has a pin). Possible because pins point at real
  Location entries and whereabouts are already derived.
