// Replays the timeline over baseline values to compute current state, per-field
// history, whereabouts and conflicts. State is never stored; it is always derived.
import { compareDates, toOrdinal } from './calendar';
import type {
  Block,
  CalendarConfig,
  Change,
  Entity,
  EntityType,
  FieldDef,
  FieldState,
  GameDate,
  Thread,
  ThreadChange,
  TimelineEntry,
  Value,
} from './types';
import { blocksOf, sameValue } from './types';

export interface ThreadEvent {
  entry: TimelineEntry;
  change: ThreadChange;
  conflict: string | null;
}

export interface Beat {
  entry: TimelineEntry;
  block: Block;
}

export interface ThreadState {
  thread: Thread;
  status: string;
  /** current sides: entityId -> motivation (insertion order kept) */
  sides: Map<string, string>;
  /** every status/side change, in order */
  events: ThreadEvent[];
  beats: Beat[];
  /** latest entry with a beat or change for this thread */
  lastTouched?: TimelineEntry;
}

export interface HistoryItem {
  entry: TimelineEntry;
  change: Change;
  before: FieldState;
  after: FieldState;
  conflict: string | null;
}

/** Where something really is, after following "with the party" / "carried by" chains. */
export interface Whereabouts {
  /** the place (entry of a nested type such as Location), if one is reached */
  place: string | null;
  /** a written location, if the chain ends in free text */
  text?: string;
  /** carriers followed to reach the place, nearest first (e.g. [Varric, The Party]) */
  via: string[];
  cycle?: boolean;
}

export interface WhereaboutsItem {
  entry: TimelineEntry;
  where: Whereabouts;
  /** true when this entry changed the entity's own location; false when it moved via a carrier */
  direct: boolean;
}

export interface Derived {
  /** included timeline entries in in-world order */
  sorted: TimelineEntry[];
  /** ids of entries included (all of them, unless a cutoff date is applied) */
  included: Set<string>;
  /** entityId -> fieldId -> value after the (included) timeline */
  current: Map<string, Record<string, FieldState>>;
  /** `${entityId}:${fieldId}` -> history in order */
  history: Map<string, HistoryItem[]>;
  /** changeId -> conflict message */
  conflicts: Map<string, string>;
  /** entryId -> number of conflicting changes */
  conflictCount: Map<string, number>;
  /** entityId -> current whereabouts (only for entries whose type has a location field) */
  where: Map<string, Whereabouts>;
  /** entityId -> starting whereabouts and every change to them, including moves via carriers */
  whereStart: Map<string, Whereabouts>;
  whereHistory: Map<string, WhereaboutsItem[]>;
  /** carrierId -> ids of entries whose location field points directly at it */
  withThem: Map<string, string[]>;
  /** threadId -> state of the thread as of the (included) timeline */
  threads: Map<string, ThreadState>;
}

export interface StopAt {
  entryId: string;
  /** apply this entry's changes with index < changeIndex, then stop */
  changeIndex: number;
  /** if set: apply all of this entry's entity changes and thread changes with index < this, then stop */
  threadChangeIndex?: number;
}

export interface DeriveOptions {
  stop?: StopAt;
  /** only apply entries dated on or before this day */
  cutoff?: GameDate | null;
  threads?: Thread[];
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

/** The field of a type that says where its entries are. */
export function locationField(type: EntityType | undefined): FieldDef | undefined {
  return type?.fields.find((f) => f.isLocation && f.kind === 'ref' && f.tracked && !f.multi);
}

function asList(s: FieldState): Value[] {
  if (!s) return [];
  return Array.isArray(s) ? s : [s];
}

function single(s: FieldState | undefined): Value | null {
  return !s ? null : Array.isArray(s) ? (s[0] ?? null) : s;
}

function baseline(entity: Entity, type: EntityType | undefined): Record<string, FieldState> {
  const out: Record<string, FieldState> = {};
  for (const f of type?.fields ?? []) {
    if (!f.tracked) continue;
    const v = entity.values[f.id] ?? null;
    out[f.id] = f.multi ? asList(v) : single(v);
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
  const cur = single(before);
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

/** Context needed to follow location chains. */
export interface WhereCtx {
  entityById: Map<string, Entity>;
  typeById: Map<string, EntityType>;
  current: Map<string, Record<string, FieldState>>;
}

function directLocation(ctx: WhereCtx, id: string): Value | null {
  const e = ctx.entityById.get(id);
  const f = e && locationField(ctx.typeById.get(e.typeId));
  return f ? single(ctx.current.get(id)?.[f.id]) : null;
}

/** Follows location -> carrier -> carrier... until a place (an entry of a nested type) is reached. */
export function resolveWhere(ctx: WhereCtx, id: string): Whereabouts {
  const via: string[] = [];
  const seen = new Set([id]);
  let v = directLocation(ctx, id);
  for (;;) {
    if (!v) return { place: null, via };
    if (v.t === 'text') return { place: null, text: v.v, via };
    const target = ctx.entityById.get(v.id);
    if (!target) return { place: null, via };
    if (ctx.typeById.get(target.typeId)?.hierarchical) return { place: target.id, via };
    if (seen.has(target.id)) return { place: null, via, cycle: true };
    seen.add(target.id);
    via.push(target.id);
    v = directLocation(ctx, target.id);
  }
}

function sameWhere(a: Whereabouts | undefined, b: Whereabouts): boolean {
  return !!a && a.place === b.place && a.text === b.text && a.via.join('>') === b.via.join('>');
}

/** Replays the timeline (optionally up to a stop point or cutoff date). */
export function derive(
  cal: CalendarConfig,
  types: EntityType[],
  entities: Entity[],
  timeline: TimelineEntry[],
  opts: DeriveOptions = {},
): Derived {
  const { stop, cutoff } = opts;
  const threadStates = new Map<string, ThreadState>();
  for (const t of opts.threads ?? []) {
    threadStates.set(t.id, {
      thread: t,
      status: t.status,
      sides: new Map(t.sides.map((sd) => [sd.entityId, sd.motivation])),
      events: [],
      beats: [],
    });
  }
  const typeById = new Map(types.map((t) => [t.id, t]));
  const fields = fieldIndex(types);
  const entityById = new Map(entities.map((e) => [e.id, e]));
  const describe = (v: Value | null) => describeValue(v, entityById);

  const current = new Map<string, Record<string, FieldState>>();
  for (const e of entities) current.set(e.id, baseline(e, typeById.get(e.typeId)));
  const ctx: WhereCtx = { entityById, typeById, current };

  const locFieldIds = new Set(types.map((t) => locationField(t)?.id).filter(Boolean) as string[]);
  const located = entities.filter((e) => locationField(typeById.get(e.typeId)));
  const where = new Map<string, Whereabouts>();
  for (const e of located) where.set(e.id, resolveWhere(ctx, e.id));
  const whereStart = new Map(where);
  const whereHistory = new Map<string, WhereaboutsItem[]>();

  const history = new Map<string, HistoryItem[]>();
  const conflicts = new Map<string, string>();
  const conflictCount = new Map<string, number>();
  const limit = cutoff ? toOrdinal(cal, cutoff) : Infinity;
  const sorted = sortTimeline(cal, timeline).filter((t) => toOrdinal(cal, t.date) <= limit);
  const included = new Set(sorted.map((t) => t.id));

  const flag = (entry: TimelineEntry, change: { id: string }, msg: string) => {
    conflicts.set(change.id, msg);
    conflictCount.set(entry.id, (conflictCount.get(entry.id) ?? 0) + 1);
  };

  outer: for (const entry of sorted) {
    let movedSomething = false;
    const directlyMoved = new Set<string>();
    const stoppingHere = stop && stop.entryId === entry.id;
    for (let i = 0; i < entry.changes.length; i++) {
      if (stoppingHere && stop.threadChangeIndex === undefined && i >= stop.changeIndex) break outer;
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
        if (locFieldIds.has(change.fieldId) && field?.isLocation) {
          movedSomething = true;
          directlyMoved.add(entity.id);
          if (!conflict && resolveWhere(ctx, entity.id).cycle) {
            conflict = `This puts ${entity.name} inside something that is itself with ${entity.name} (a loop).`;
          }
        }
      }
      if (conflict) flag(entry, change, conflict);
      const key = `${change.entityId}:${change.fieldId}`;
      if (!history.has(key)) history.set(key, []);
      history.get(key)!.push({ entry, change, before, after, conflict });
    }
    if (movedSomething) {
      // Anything whose resolved place changed moved, either itself or because its carrier did.
      for (const e of located) {
        const w = resolveWhere(ctx, e.id);
        if (!sameWhere(where.get(e.id), w)) {
          where.set(e.id, w);
          if (!whereHistory.has(e.id)) whereHistory.set(e.id, []);
          whereHistory.get(e.id)!.push({ entry, where: w, direct: directlyMoved.has(e.id) });
        }
      }
    }
    // Thread beats and changes.
    for (const block of blocksOf(entry)) {
      for (const tid of block.threadIds) {
        const ts = threadStates.get(tid);
        if (ts) {
          ts.beats.push({ entry, block });
          ts.lastTouched = entry;
        }
      }
    }
    const tchanges = entry.threadChanges ?? [];
    for (let i = 0; i < tchanges.length; i++) {
      if (stoppingHere && (stop.threadChangeIndex === undefined || i >= stop.threadChangeIndex)) break outer;
      const change = tchanges[i];
      const ts = threadStates.get(change.threadId);
      const conflict = ts ? applyThreadChange(ts, change, describe) : 'The thread this change refers to was deleted.';
      if (conflict) flag(entry, change, conflict);
      if (ts) {
        ts.events.push({ entry, change, conflict });
        ts.lastTouched = entry;
      }
    }
    if (stoppingHere) break;
  }

  const withThem = new Map<string, string[]>();
  for (const e of located) {
    const v = directLocation(ctx, e.id);
    if (v?.t !== 'ref') continue;
    const target = entityById.get(v.id);
    if (!target || typeById.get(target.typeId)?.hierarchical) continue;
    if (!withThem.has(v.id)) withThem.set(v.id, []);
    withThem.get(v.id)!.push(e.id);
  }

  return { sorted, included, current, history, conflicts, conflictCount, where, whereStart, whereHistory, withThem, threads: threadStates };
}

function sameText(a: string | null | undefined, b: string | null | undefined): boolean {
  return (a ?? '').trim() === (b ?? '').trim();
}

/** Applies a thread change, returning a conflict message (or null). */
export function applyThreadChange(
  ts: ThreadState,
  change: ThreadChange,
  describe: (v: Value | null) => string,
): string | null {
  const who = (id: string) => describe({ t: 'ref', id });
  switch (change.op) {
    case 'status': {
      const conflict = sameText(change.from, ts.status)
        ? null
        : `Recorded as changing from ${change.from || '(none)'}, but the thread is ${ts.status || '(none)'} at this point.`;
      ts.status = change.to;
      return conflict;
    }
    case 'motivation': {
      if (!ts.sides.has(change.entityId)) {
        // Flag it, but don't silently make them a side: that takes an explicit "add a side".
        return `${who(change.entityId)} is not a side of this thread at this point.`;
      }
      const cur = ts.sides.get(change.entityId)!;
      ts.sides.set(change.entityId, change.to);
      return sameText(change.from, cur) ? null : `Recorded as changing from “${change.from ?? ''}”, but the motivation is “${cur}” at this point.`;
    }
    case 'addSide': {
      const already = ts.sides.has(change.entityId);
      ts.sides.set(change.entityId, change.to);
      return already ? `${who(change.entityId)} is already a side of this thread at this point.` : null;
    }
    case 'removeSide': {
      const had = ts.sides.delete(change.entityId);
      return had ? null : `${who(change.entityId)} is not a side of this thread at this point.`;
    }
  }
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
  const d = derive(cal, types, entities, [...others, draft], { stop: { entryId: draft.id, changeIndex } });
  return d.current.get(entityId)?.[fieldId] ?? null;
}

/** A thread's state just before thread change `threadChangeIndex` of `draft`. */
export function threadBefore(
  cal: CalendarConfig,
  types: EntityType[],
  entities: Entity[],
  timeline: TimelineEntry[],
  threads: Thread[],
  draft: TimelineEntry,
  threadChangeIndex: number,
  threadId: string,
): ThreadState | undefined {
  const others = timeline.filter((t) => t.id !== draft.id);
  const d = derive(cal, types, entities, [...others, draft], {
    threads,
    stop: { entryId: draft.id, changeIndex: Infinity, threadChangeIndex },
  });
  return d.threads.get(threadId);
}

export interface Connection {
  entity: Entity;
  field: FieldDef;
  targetId: string;
}

/**
 * For every entry, which other entries currently point at it through a ref field
 * (tracked fields use current derived state; static fields use stored values).
 * Location fields are left out: those are shown as presence / "with them" instead.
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
      if (f.kind !== 'ref' || f.isLocation) continue;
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

export interface Presence {
  entity: Entity;
  where: Whereabouts;
}

/** Everything whose resolved place is this location or any place inside it. */
export function presentAt(entities: Entity[], where: Map<string, Whereabouts>, locationId: string): Presence[] {
  const ids = new Set([locationId, ...descendants(entities, locationId)]);
  const out: Presence[] = [];
  for (const e of entities) {
    const w = where.get(e.id);
    if (w?.place && ids.has(w.place)) out.push({ entity: e, where: w });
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
