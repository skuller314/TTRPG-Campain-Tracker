# Campaign Tracker

A local-first GM tool for keeping a TTRPG campaign's details straight: a free-form
**wiki** of characters, locations, factions and items, plus a **timeline** of sessions
and events whose structured changes drive each entry's current state.

Everything stays in your browser on your device. Export to JSON for backups.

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

- **Wiki entries** have a name, aliases (search only), free prose, plain details, and a
  *starting state* for tracked fields (Life, Location, Factions…).
- **Auto-references**: when you save prose, any other entry's exact name typed in it is
  linked. Each page lists **References** and **Referenced by**. Links are only updated
  when you edit that prose, never retroactively.
- **Locations nest** (city › market › tavern). A location's *Present here* list includes
  everyone in it or any place inside it.
- **Timeline entries** are sessions or GM events with an in-world date, a summary and a
  list of changes: `+ Add change → pick entry → pick field → (from) changed to (value)`.
  Multi-value fields (Factions) use *joins / leaves*. Written one-off values are allowed.
- **Conflicts**: if an entry's change no longer matches what earlier entries say (e.g. you
  backdate a move), that change gets a quiet ⚠ badge. *Re-sync* in the editor fixes it.
- **Search**: `Ctrl/Cmd+K` or `/` searches names and aliases.
- **Setup**: campaign name, calendar (months, festival days, weekdays, era), entry types
  and fields, JSON export/import.

See [PLAN.md](PLAN.md) for the design and what comes next (the query/lookup layer).
