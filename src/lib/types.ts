// Core data model. See PLAN.md.

export type FieldKind = 'choice' | 'ref' | 'text';

export interface FieldDef {
  id: string;
  name: string;
  kind: FieldKind;
  /** tracked fields change only via timeline changes; static fields are edited on the wiki page */
  tracked: boolean;
  /** multi-valued fields hold a set of values and are changed with add/remove */
  multi: boolean;
  /** for 'choice' fields */
  options?: string[];
  /** for 'ref' fields: entity types the value may point to (empty/undefined = any type) */
  refTypeIds?: string[];
  /** @deprecated pre-v2 single target type; migrated to refTypeIds */
  refTypeId?: string;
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

export type ChangeOp = 'set' | 'add' | 'remove';

export interface Change {
  id: string;
  entityId: string;
  fieldId: string;
  op: ChangeOp;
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
  /** full summary text (kept in sync with `blocks`; used for search, excerpts and references) */
  summary: string;
  /**
   * The summary as paragraph blocks. A block tagged with threads is a beat. Older entries
   * without blocks are split on blank lines when read (see blocksOf).
   */
  blocks?: Block[];
  changes: Change[];
  /** changes to threads: status, sides joining/leaving, side motivations */
  threadChanges?: ThreadChange[];
  /** entity ids detected in summary at last save */
  refs: string[];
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
  /** entity ids named in this paragraph at last commit */
  refs?: string[];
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

export interface CalendarMonth {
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

/**
 * Work in progress. Exactly one per entry (keyed by the entry's id). Drafts live in their own
 * table: they are never searched, auto-linked, or applied to the timeline until committed.
 */
export type Draft =
  | { id: string; kind: 'entity'; isNew: boolean; data: Entity; updatedAt: number }
  | { id: string; kind: 'timeline'; isNew: boolean; data: TimelineEntry; updatedAt: number }
  | { id: string; kind: 'thread'; isNew: boolean; data: Thread; updatedAt: number };

/** The summary of an entry as blocks; older entries are split on blank lines (deterministic ids). */
export function blocksOf(entry: Pick<TimelineEntry, 'id' | 'summary' | 'blocks' | 'kind'>): Block[] {
  if (entry.blocks?.length) return entry.blocks;
  const parts = entry.summary.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return (parts.length ? parts : ['']).map((text, i) => ({
    id: `${entry.id}-p${i}`,
    text,
    threadIds: [],
    known: entry.kind === 'session',
  }));
}

export function joinBlocks(blocks: Block[]): string {
  return blocks.map((b) => b.text.trim()).filter(Boolean).join('\n\n');
}

export function newId(): string {
  return crypto.randomUUID();
}

export function sameValue(a: Value | null | undefined, b: Value | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  if (a.t !== b.t) return false;
  return a.t === 'ref' ? a.id === (b as { id: string }).id : a.v.trim().toLowerCase() === (b as { v: string }).v.trim().toLowerCase();
}
