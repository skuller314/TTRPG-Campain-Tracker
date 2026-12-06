// Replays the timeline over baseline values to compute current state, per-field
// history and conflicts. State is never stored; it is always derived from changes.
import { compareDates } from './calendar';
import type {
  CalendarConfig,
  Change,
  Entity,
  EntityType,
  FieldDef,
  FieldState,
  TimelineEntry,
  Value,
} from './types';
import { sameValue } from './types';

export interface HistoryItem {
  entry: TimelineEntry;
  change: Change;
  before: FieldState;
  after: FieldState;
  conflict: string | null;
}

export interface Derived {
  /** timeline entries in in-world order */
  sorted: TimelineEntry[];
  /** entityId -> fieldId -> value after the whole timeline */
  current: Map<string, Record<string, FieldState>>;
  /** `${entityId}:${fieldId}` -> history in order */
  history: Map<string, HistoryItem[]>;
  /** changeId -> conflict message */
  conflicts: Map<string, string>;
  /** entryId -> number of conflicting changes */
  conflictCount: Map<string, number>;
}

export interface StopAt {
  entryId: string;
  /** apply this entry's changes with index < changeIndex, then stop */
  changeIndex: number;
}

export function sortTimeline(cal: CalendarConfig, entries: TimelineEntry[]): TimelineEntry[] {
  return [...entries].sort(
    (a, b) => compareDates(cal, a.date, b.date) || a.order - b.order || a.createdAt - b.createdAt,
  );
}

export function fieldIndex(types: EntityType[]): Map<string, Map<string, FieldDef>> {
  const m = new Map<string, Map<string, FieldDef>>();
  for (const t of types) m.set(t.id, new Map(t.fields.map((f) => [f.id, f])));
  return m;
}

function asList(s: FieldState): Value[] {
  if (!s) return [];
  return Array.isArray(s) ? s : [s];
}

function baseline(entity: Entity, type: EntityType | undefined): Record<string, FieldState> {
  const out: Record<string, FieldState> = {};
  for (const f of type?.fields ?? []) {
    if (!f.tracked) continue;
    const v = entity.values[f.id] ?? null;
    out[f.id] = f.multi ? asList(v) : Array.isArray(v) ? (v[0] ?? null) : v;
  }
  return out;
}

/** Applies one change to a state record, returning a conflict message (or null). */
export function applyChange(
  state: Record<string, FieldState>,
  change: Change,
  field: FieldDef | undefined,
  describe: (v: Value | null) => string,
): string | null {
  if (!field) return 'This field no longer exists on the entry’s type.';
  const before = state[change.fieldId] ?? (field.multi ? [] : null);
  if (field.multi) {
    const list = asList(before);
    if (change.op === 'add') {
      if (!change.to) return null;
      if (list.some((v) => sameValue(v, change.to))) {
        return `Already includes ${describe(change.to)} at this point.`;
      }
      state[change.fieldId] = [...list, change.to];
      return null;
    }
    if (change.op === 'remove') {
      if (!change.to) return null;
      if (!list.some((v) => sameValue(v, change.to))) {
        return `Does not include ${describe(change.to)} at this point.`;
      }
      state[change.fieldId] = list.filter((v) => !sameValue(v, change.to));
      return null;
    }
    // 'set' on a multi field (field was changed from single to multi): replace the set.
    state[change.fieldId] = change.to ? [change.to] : [];
    return null;
  }
  const cur = Array.isArray(before) ? (before[0] ?? null) : before;
  let conflict: string | null = null;
  if (change.op === 'set' && !sameValue(change.from, cur)) {
    conflict = `Recorded as changing from ${describe(change.from)}, but the timeline says ${describe(cur)} at this point.`;
  }
  if (change.op === 'remove') {
    state[change.fieldId] = sameValue(cur, change.to) ? null : cur;
  } else {
    state[change.fieldId] = change.to;
  }
  return conflict;
}

export function describeValue(v: Value | null | undefined, entities: Map<string, Entity>): string {
  if (!v) return '(none)';
  if (v.t === 'ref') return entities.get(v.id)?.name ?? '(deleted entry)';
  return v.v || '(blank)';
}

export function describeState(s: FieldState | undefined, entities: Map<string, Entity>): string {
  const list = asList(s ?? null);
  if (!list.length) return '(none)';
  return list.map((v) => describeValue(v, entities)).join(', ');
}

/**
 * Replays the timeline. If `stop` is given, returns the state just before that point
 * (used to auto-fill a change's "from" value).
 */
export function derive(
  cal: CalendarConfig,
  types: EntityType[],
  entities: Entity[],
  timeline: TimelineEntry[],
  stop?: StopAt,
): Derived {
  const typeById = new Map(types.map((t) => [t.id, t]));
  const fields = fieldIndex(types);
  const entityById = new Map(entities.map((e) => [e.id, e]));
  const describe = (v: Value | null) => describeValue(v, entityById);

  const current = new Map<string, Record<string, FieldState>>();
  for (const e of entities) current.set(e.id, baseline(e, typeById.get(e.typeId)));

  const history = new Map<string, HistoryItem[]>();
  const conflicts = new Map<string, string>();
  const conflictCount = new Map<string, number>();
  const sorted = sortTimeline(cal, timeline);

  outer: for (const entry of sorted) {
    for (let i = 0; i < entry.changes.length; i++) {
      if (stop && stop.entryId === entry.id && i >= stop.changeIndex) break outer;
      const change = entry.changes[i];
      const entity = entityById.get(change.entityId);
      let conflict: string | null;
      let before: FieldState = null;
      let after: FieldState = null;
      if (!entity) {
        conflict = 'The entry this change refers to was deleted.';
      } else {
        const state = current.get(entity.id)!;
        const field = fields.get(entity.typeId)?.get(change.fieldId);
        before = state[change.fieldId] ?? null;
        conflict = applyChange(state, change, field, describe);
        after = state[change.fieldId] ?? null;
      }
      if (conflict) {
        conflicts.set(change.id, conflict);
        conflictCount.set(entry.id, (conflictCount.get(entry.id) ?? 0) + 1);
      }
      const key = `${change.entityId}:${change.fieldId}`;
      if (!history.has(key)) history.set(key, []);
      history.get(key)!.push({ entry, change, before, after, conflict });
    }
    if (stop && stop.entryId === entry.id) break;
  }

  return { sorted, current, history, conflicts, conflictCount };
}

/** The value a field has just before change `changeIndex` of `draft` (draft replaces any saved copy). */
export function valueBefore(
  cal: CalendarConfig,
  types: EntityType[],
  entities: Entity[],
  timeline: TimelineEntry[],
  draft: TimelineEntry,
  changeIndex: number,
  entityId: string,
  fieldId: string,
): FieldState {
  const others = timeline.filter((t) => t.id !== draft.id);
  const d = derive(cal, types, entities, [...others, draft], { entryId: draft.id, changeIndex });
  return d.current.get(entityId)?.[fieldId] ?? null;
}

export interface Connection {
  entity: Entity;
  field: FieldDef;
  /** the entry actually pointed to (for recursive location presence this may be a sub-location) */
  targetId: string;
}

/**
 * For every entry, which other entries currently point at it through a ref field
 * (tracked fields use current derived state; static fields use stored values).
 */
export function connections(
  types: EntityType[],
  entities: Entity[],
  current: Map<string, Record<string, FieldState>>,
): Map<string, Connection[]> {
  const typeById = new Map(types.map((t) => [t.id, t]));
  const out = new Map<string, Connection[]>();
  for (const e of entities) {
    const type = typeById.get(e.typeId);
    if (!type) continue;
    for (const f of type.fields) {
      if (f.kind !== 'ref') continue;
      const state = f.tracked ? current.get(e.id)?.[f.id] : e.values[f.id];
      for (const v of asList(state ?? null)) {
        if (v.t !== 'ref') continue;
        if (!out.has(v.id)) out.set(v.id, []);
        out.get(v.id)!.push({ entity: e, field: f, targetId: v.id });
      }
    }
  }
  return out;
}

/** All descendants of an entry via parentId (cycle-safe). */
export function descendants(entities: Entity[], rootId: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const e of entities) {
    if (!e.parentId) continue;
    if (!children.has(e.parentId)) children.set(e.parentId, []);
    children.get(e.parentId)!.push(e.id);
  }
  const seen = new Set<string>();
  const stack = [...(children.get(rootId) ?? [])];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id) || id === rootId) continue;
    seen.add(id);
    stack.push(...(children.get(id) ?? []));
  }
  return seen;
}

/** Entries whose current location field points at this location or any sub-location. */
export function presentAt(
  entities: Entity[],
  conns: Map<string, Connection[]>,
  locationId: string,
): Connection[] {
  const ids = [locationId, ...descendants(entities, locationId)];
  const out: Connection[] = [];
  for (const id of ids) {
    for (const c of conns.get(id) ?? []) if (c.field.isLocation) out.push(c);
  }
  return out;
}

/** Ancestor chain from the root down to (but excluding) the entry. Cycle-safe. */
export function ancestors(byId: Map<string, Entity>, entity: Entity): Entity[] {
  const chain: Entity[] = [];
  const seen = new Set([entity.id]);
  let p = entity.parentId ? byId.get(entity.parentId) : undefined;
  while (p && !seen.has(p.id)) {
    chain.unshift(p);
    seen.add(p.id);
    p = p.parentId ? byId.get(p.parentId) : undefined;
  }
  return chain;
}
