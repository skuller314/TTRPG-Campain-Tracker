# Campaign Tracker

A local-first GM tool for keeping a TTRPG campaign's details straight: a free-form
**wiki** of characters, locations, factions and items, plus a **timeline** of sessions
and events whose structured changes drive each entry's current state.

Everything stays in your browser on your device. Export a backup (.zip) regularly.

## Running it

```bash
npm install
```

```bash
npm run dev
```

Then open the printed local URL. To make a static build you can open from any web
server (or GitHub Pages), run `npm run build` and serve the `dist/` folder.

```bash
npm test
```

## How it works

- **Wiki entries** have a name, aliases (search only), free prose, plain details (species,
  class, pronouns…), and a *starting state* for tracked fields (Life, Location, Factions…).
- **Drafts**: anything you create or edit is saved as a draft automatically, even if you
  click away mid-edit. Drafts aren't searchable, linkable, or applied to the timeline until
  you **Commit**. Each entry has at most one draft; find them under **Drafts** in the sidebar.
- **Auto-references**: when you commit prose, any other entry's exact name typed in it is
  linked. Each page lists **References** and **Referenced by**. Links are only updated
  when you edit that prose, never retroactively.
- **Locations nest** (city › market › tavern). A location's *Present here* list includes
  everyone in it or any place inside it.
- **Moving together**: a Location can be a place *or* something that travels — a group
  (Location: The Party) or, for items, the character carrying them. Pages show the real place
  ("Luruar Road, with The Party"). Moving the group moves everyone and everything with it,
  and each one's location history records it ("moved with The Party"). To split off, change
  that character's Location from the group to a place.
- **Timeline entries** are sessions or GM events with an in-world date, a summary and a
  list of changes: `+ Add change → pick entry → pick field → (from) changed to (value)`.
  Multi-value fields (Factions) use *joins / leaves*. Written one-off values are allowed.
- **Threads** (sidebar → Threads) are the story layer: situations like "The Widower's Vengeance".
  - **Beats**: a timeline summary is written once as paragraphs (Enter twice for a new one).
    Tag any paragraph with one or more threads using **+ thread** beside it; that makes it a
    beat. A paragraph can belong to several threads, and its chips link to each of them.
  - Each beat is **✔ Known** or **faded ✔ Unknown** to the players (sessions default to known,
    events to unknown). It's one shared label, so it's the same in every thread.
  - A thread page reads its beats start to finish in story order, with a **What the players
    know** toggle, the thread's **sides** (who has a stake and what they want), and who's
    involved.
  - **+ Thread change** in a timeline entry changes a thread's status, adds or removes a side,
    or rewrites a side's motivation as the story turns. Wiki pages list the threads an entry
    is a side of, with its current motivation.
- **Maps** (on any location's page → *+ Add a map*): upload an image, kept exactly as given.
  Pan by dragging, zoom with the wheel, pinch or the +/− buttons. In *Edit pins*, click the map to
  drop a pin:
  - a **place** pin links to a Location; clicking it opens that location's page (its own map is on
    its page, and the breadcrumb leads back up);
  - a **keyed room** (1, 2, 3… or A, B, C…, following the last one) holds notes inside the map.
    When running it, click a key to read its notes in the side panel; names in them are links.
    Rooms aren't wiki entries: entries named in them show the *location* under "Referenced by".
- **Conflicts**: if a change no longer matches what earlier entries say (e.g. you backdate a
  move), it gets a quiet ⚠ badge. *Re-sync* in the editor fixes it.
- **Viewing the past**: use *Viewing: now ▾* at the top to pick a date. Every page then shows
  states, locations and who was where as of the end of that day, read-only.
- **Search**: `Ctrl/Cmd+K` or `/` searches names and aliases.
- **Setup**: campaign name, calendar (months, festival days, weekdays, era), entry types
  and fields, backup export/import (a .zip with your campaign and the original map images).
  Older backups, including plain .json ones, and existing data are upgraded automatically.

See [PLAN.md](PLAN.md) for the design and what comes next (the query/lookup layer).
