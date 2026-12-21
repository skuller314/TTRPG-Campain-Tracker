import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { db } from './lib/db';
import { connections, derive, type Connection, type Derived } from './lib/derive';
import { entryRefs, mapRefs, type Draft, type Entity, type EntityType, type FieldDef, type GameDate, type MapDoc, type Settings, type Thread, type TimelineEntry } from './lib/types';

export interface Campaign {
  settings: Settings;
  types: EntityType[];
  typeById: Map<string, EntityType>;
  /** committed entries only; drafts are never searchable or linkable */
  entities: Entity[];
  entityById: Map<string, Entity>;
  /** all committed timeline entries (including ones after the "as of" date) */
  timeline: TimelineEntry[];
  timelineById: Map<string, TimelineEntry>;
  drafts: Draft[];
  draftById: Map<string, Draft>;
  /** committed threads */
  threads: Thread[];
  threadById: Map<string, Thread>;
  /** locationId -> its map (pins only; images are loaded where shown) */
  mapByLocation: Map<string, MapDoc>;
  /** state as of `asOf` (or the whole timeline when viewing "now") */
  derived: Derived;
  conns: Map<string, Connection[]>;
  /** referencedBy[id] = wiki entries and timeline entries whose saved text names `id` (a map's rooms count as its location) */
  referencedBy: Map<string, { entities: Entity[]; timeline: TimelineEntry[] }>;
  field(typeId: string, fieldId: string): FieldDef | undefined;
  /** when set, the whole app shows the story as of the end of this day and is read-only */
  asOf: GameDate | null;
  setAsOf(d: GameDate | null): void;
  readOnly: boolean;
}

const Ctx = createContext<Campaign | null>(null);
const AS_OF_KEY = 'campaign-tracker:asOf';

export function CampaignProvider({ children }: { children: ReactNode }) {
  const settings = useLiveQuery(() => db.settings.get('main'));
  const types = useLiveQuery(() => db.types.orderBy('order').toArray());
  const entities = useLiveQuery(() => db.entities.toArray());
  const timeline = useLiveQuery(() => db.timeline.toArray());
  const drafts = useLiveQuery(() => db.drafts.orderBy('updatedAt').reverse().toArray());
  const threads = useLiveQuery(() => db.threads.toArray());
  const maps = useLiveQuery(() => db.maps.toArray());
  const [asOf, setAsOf] = useState<GameDate | null>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(AS_OF_KEY) ?? 'null');
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (asOf) sessionStorage.setItem(AS_OF_KEY, JSON.stringify(asOf));
    else sessionStorage.removeItem(AS_OF_KEY);
  }, [asOf]);

  const value = useMemo<Campaign | null>(() => {
    if (!settings || !types || !entities || !timeline || !drafts || !threads || !maps) return null;
    const typeById = new Map(types.map((t) => [t.id, t]));
    const entityById = new Map(entities.map((e) => [e.id, e]));
    const timelineById = new Map(timeline.map((t) => [t.id, t]));
    const derived = derive(settings.calendar, types, entities, timeline, { cutoff: asOf, threads });
    const conns = connections(types, entities, derived.current);
    const referencedBy: Campaign['referencedBy'] = new Map();
    const slot = (id: string) => {
      if (!referencedBy.has(id)) referencedBy.set(id, { entities: [], timeline: [] });
      return referencedBy.get(id)!;
    };
    const mapByLocation = new Map(maps.map((m) => [m.locationId, m]));
    for (const e of entities) {
      const map = mapByLocation.get(e.id);
      const named = new Set([...e.refs, ...(map ? mapRefs(map) : [])]);
      for (const r of named) if (r !== e.id) slot(r).entities.push(e);
    }
    for (const t of derived.sorted) for (const r of entryRefs(t)) slot(r).timeline.push(t);
    return {
      settings,
      types,
      typeById,
      entities,
      entityById,
      timeline,
      timelineById,
      drafts,
      draftById: new Map(drafts.map((d) => [d.id, d])),
      threads,
      threadById: new Map(threads.map((t) => [t.id, t])),
      mapByLocation,
      derived,
      conns,
      referencedBy,
      field: (typeId, fieldId) => typeById.get(typeId)?.fields.find((f) => f.id === fieldId),
      asOf,
      setAsOf,
      readOnly: !!asOf,
    };
  }, [settings, types, entities, timeline, drafts, threads, maps, asOf]);

  if (!value) return <div className="loading">Loading campaign…</div>;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCampaign(): Campaign {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCampaign outside provider');
  return c;
}
