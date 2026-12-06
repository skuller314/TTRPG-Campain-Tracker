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
  /** for 'ref' fields: the entity type id the value must point to (undefined = any type) */
  refTypeId?: string;
  /** marks the field used for "who is present at this location" */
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
  summary: string;
  changes: Change[];
  /** entity ids detected in summary at last save */
  refs: string[];
  createdAt: number;
  updatedAt: number;
}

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
}

export function newId(): string {
  return crypto.randomUUID();
}

export function sameValue(a: Value | null | undefined, b: Value | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  if (a.t !== b.t) return false;
  return a.t === 'ref' ? a.id === (b as { id: string }).id : a.v.trim().toLowerCase() === (b as { v: string }).v.trim().toLowerCase();
}
