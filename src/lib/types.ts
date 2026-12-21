// Core data model. See PLAN.md.

export interface FieldDef {
  id: string;
  name: string;
  kind: 'choice' | 'ref' | 'text';
  /** tracked fields change only via timeline changes; static fields are edited on the wiki page */
  tracked: boolean;
  /** multi-valued fields hold a set of values and are changed with add/remove */
  multi: boolean;
  /** for 'choice' fields */
  options?: string[];
  /** for 'ref' fields: entity types the value may point to (empty/undefined = any type) */
  refTypeIds?: string[];
  /**
   * Marks the field that says where this entry is. It may point at a place (an entry of a
   * nested type, e.g. Location) or at something else that has a location (a group, a
   * character carrying an item). The real place is found by following that chain.
   */
  isLocation?: boolean;
}

export interface EntityType {
  id: string;
  name: string;
  /** plural label for lists */
  plural: string;
  /** hierarchical types (e.g. Location) can have a parent entry of the same type */
  hierarchical: boolean;
  fields: FieldDef[];
  order: number;
}

/** A single field value. `ref` points at another entry by id; `text` is a choice option or free text. */
export type Value = { t: 'ref'; id: string } | { t: 'text'; v: string };

/** Stored value of a field: single value, list (multi), or unset. */
export type FieldState = Value | Value[] | null;

export interface Entity {
  id: string;
  typeId: string;
  name: string;
  aliases: string[];
  prose: string;
  parentId?: string;
  /** static field values + baseline (pre-timeline) values of tracked fields, keyed by field id */
  values: Record<string, FieldState>;
  /** entity ids detected in prose at last save */
  refs: string[];
  createdAt: number;
  updatedAt: number;
}

export interface GameDate {
  year: number;
  /** 0-based index into calendar.months */
  month: number;
  /** 1-based day of month */
  day: number;
}

export interface Change {
  id: string;
  entityId: string;
  fieldId: string;
  op: 'set' | 'add' | 'remove';
  /** for 'set': the value the field had when this change was recorded */
  from: Value | null;
  /** for 'set': new value (null = cleared). for add/remove: the value added/removed */
  to: Value | null;
}

export interface TimelineEntry {
  id: string;
  kind: 'session' | 'event';
  sessionName: string;
  date: GameDate;
  /** tie-breaker for entries on the same date (lower first) */
  order: number;
  /** the summary, as paragraphs. A paragraph tagged with threads is a beat (see entryText) */
  blocks: Block[];
  changes: Change[];
  /** changes to threads: status, sides joining/leaving, side motivations */
  threadChanges: ThreadChange[];
  createdAt: number;
  updatedAt: number;
}

/** One paragraph of a timeline entry summary. */
export interface Block {
  /** stable id, so tags survive edits and reordering */
  id: string;
  text: string;
  /** threads this paragraph is a beat of */
  threadIds: string[];
  /** whether the players know this (shown once tagged). Defaults: session known, event unknown */
  known: boolean;
  /** entity ids named in this paragraph when it was last committed */
  refs: string[];
}

export const THREAD_STATUSES = ['Seeded', 'Simmering', 'Active', 'Climax', 'Resolved', 'Abandoned'] as const;

/** A character or faction's stake in a thread. */
export interface Side {
  entityId: string;
  motivation: string;
}

/** A story thread: a situation that develops through tagged beats across the timeline. */
export interface Thread {
  id: string;
  title: string;
  premise: string;
  /** status before anything on the timeline; later changed by thread changes */
  status: string;
  /** sides before anything on the timeline */
  sides: Side[];
  createdAt: number;
  updatedAt: number;
}

export type ThreadChange =
  | { id: string; threadId: string; op: 'status'; from: string | null; to: string }
  | { id: string; threadId: string; op: 'motivation'; entityId: string; from: string | null; to: string }
  | { id: string; threadId: string; op: 'addSide'; entityId: string; to: string }
  | { id: string; threadId: string; op: 'removeSide'; entityId: string };

interface CalendarMonth {
  name: string;
  days: number;
  /** festival/intercalary days that sit outside the normal week cycle are still counted as days */
  intercalary?: boolean;
}

export interface CalendarConfig {
  months: CalendarMonth[];
  weekdays: string[];
  eraLabel: string;
  /** weekday index (0-based) of day 1, month 0, year 0 */
  epochWeekday: number;
}

export interface Settings {
  id: 'main';
  campaignName: string;
  calendar: CalendarConfig;
  /** data layout version, used for migrations */
  schemaVersion?: number;
}

/** A spot on a map: a place (a Location entry) or a keyed room whose notes live in the map. */
export type Pin =
  | { id: string; kind: 'place'; x: number; y: number; entityId: string }
  | {
      id: string;
      kind: 'key';
      x: number;
      y: number;
      label: string;
      title: string;
      text: string;
      /** entity ids named in title or text when last committed */
      refs: string[];
    };

/** A location's map (at most one per location). */
export interface MapDoc {
  id: string;
  locationId: string;
  /** x and y are fractions (0–1) of the image's width and height */
  pins: Pin[];
  createdAt: number;
  updatedAt: number;
}

/** The uploaded map image, kept byte-for-byte as uploaded (id = the map's id). */
export interface MapImage {
  id: string;
  blob: Blob;
  name: string;
  type: string;
  width: number;
  height: number;
}

/**
 * Work in progress. Exactly one per entry (keyed by the entry's id). Drafts live in their own
 * table: they are never searched, auto-linked, or applied to the timeline until committed.
 */
export type Draft =
  | { id: string; kind: 'entity'; isNew: boolean; data: Entity; updatedAt: number }
  | { id: string; kind: 'timeline'; isNew: boolean; data: TimelineEntry; updatedAt: number }
  | { id: string; kind: 'thread'; isNew: boolean; data: Thread; updatedAt: number }
  | { id: string; kind: 'map'; isNew: boolean; data: MapDoc; updatedAt: number };

/** An entry's summary as one text: its paragraphs separated by blank lines. */
export function entryText(entry: Pick<TimelineEntry, 'blocks'>): string {
  return entry.blocks.map((b) => b.text.trim()).filter(Boolean).join('\n\n');
}

/** Entries named anywhere in a timeline entry's summary (its paragraphs' references). */
export function entryRefs(entry: Pick<TimelineEntry, 'blocks'>): string[] {
  return [...new Set(entry.blocks.flatMap((b) => b.refs))];
}

export function newId(): string {
  return crypto.randomUUID();
}

export function sameValue(a: Value | null | undefined, b: Value | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  if (a.t !== b.t) return false;
  return a.t === 'ref' ? a.id === (b as { id: string }).id : a.v.trim().toLowerCase() === (b as { v: string }).v.trim().toLowerCase();
}

/** Entries named in a map's room notes; they count as named by the map's location. */
export function mapRefs(map: MapDoc): string[] {
  return [...new Set(map.pins.flatMap((p) => (p.kind === 'key' ? p.refs : [])))];
}

/** A field state as a list (multi fields), whatever shape it was stored in. */
export function asList(s: FieldState | undefined): Value[] {
  return !s ? [] : Array.isArray(s) ? s : [s];
}

/** A field state as one value (single fields), whatever shape it was stored in. */
export function single(s: FieldState | undefined): Value | null {
  return !s ? null : Array.isArray(s) ? (s[0] ?? null) : s;
}

/** Appends to the list stored under `key`, creating the list if needed. */
export function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
