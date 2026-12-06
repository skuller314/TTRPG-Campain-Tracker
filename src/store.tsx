import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { db } from './lib/db';
import { connections, derive, type Connection, type Derived } from './lib/derive';
import type { Entity, EntityType, FieldDef, Settings, TimelineEntry } from './lib/types';

export interface Campaign {
  settings: Settings;
  types: EntityType[];
  typeById: Map<string, EntityType>;
  entities: Entity[];
  entityById: Map<string, Entity>;
  timeline: TimelineEntry[];
  timelineById: Map<string, TimelineEntry>;
  derived: Derived;
  conns: Map<string, Connection[]>;
  /** referencedBy[id] = wiki entries and timeline entries whose saved prose names `id` */
  referencedBy: Map<string, { entities: Entity[]; timeline: TimelineEntry[] }>;
  field(typeId: string, fieldId: string): FieldDef | undefined;
}

const Ctx = createContext<Campaign | null>(null);

export function CampaignProvider({ children }: { children: ReactNode }) {
  const settings = useLiveQuery(() => db.settings.get('main'));
  const types = useLiveQuery(() => db.types.orderBy('order').toArray());
  const entities = useLiveQuery(() => db.entities.toArray());
  const timeline = useLiveQuery(() => db.timeline.toArray());

  const value = useMemo<Campaign | null>(() => {
    if (!settings || !types || !entities || !timeline) return null;
    const typeById = new Map(types.map((t) => [t.id, t]));
    const entityById = new Map(entities.map((e) => [e.id, e]));
    const timelineById = new Map(timeline.map((t) => [t.id, t]));
    const derived = derive(settings.calendar, types, entities, timeline);
    const conns = connections(types, entities, derived.current);
    const referencedBy: Campaign['referencedBy'] = new Map();
    const slot = (id: string) => {
      if (!referencedBy.has(id)) referencedBy.set(id, { entities: [], timeline: [] });
      return referencedBy.get(id)!;
    };
    for (const e of entities) for (const r of e.refs) slot(r).entities.push(e);
    for (const t of derived.sorted) for (const r of t.refs) slot(r).timeline.push(t);
    return {
      settings,
      types,
      typeById,
      entities,
      entityById,
      timeline,
      timelineById,
      derived,
      conns,
      referencedBy,
      field: (typeId, fieldId) => typeById.get(typeId)?.fields.find((f) => f.id === fieldId),
    };
  }, [settings, types, entities, timeline]);

  if (!value) return <div className="loading">Loading campaign…</div>;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCampaign(): Campaign {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCampaign outside provider');
  return c;
}
