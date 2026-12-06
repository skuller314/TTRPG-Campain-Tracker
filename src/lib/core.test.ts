import { describe, expect, it } from 'vitest';
import { compareDates, formatDate, toOrdinal, weekdayOf } from './calendar';
import { DEFAULT_CALENDAR as cal } from './calendar';
import { defaultTypes, TYPE_IDS } from './defaults';
import { connections, derive, descendants, presentAt, valueBefore } from './derive';
import { detectReferences } from './references';
import { searchEntities } from './search';
import type { Change, Entity, GameDate, TimelineEntry, Value } from './types';

const types = defaultTypes();
let n = 0;
function ent(name: string, typeId: string, extra: Partial<Entity> = {}): Entity {
  return { id: name.toLowerCase().replace(/\W+/g, '-'), typeId, name, aliases: [], prose: '', values: {}, refs: [], createdAt: n++, updatedAt: 0, ...extra };
}
const ref = (id: string): Value => ({ t: 'ref', id });
const txt = (v: string): Value => ({ t: 'text', v });
function entry(id: string, date: GameDate, changes: Omit<Change, 'id'>[], order = 0): TimelineEntry {
  return {
    id, kind: 'session', sessionName: id, date, order, summary: id, refs: [], createdAt: n++, updatedAt: 0,
    changes: changes.map((c, i) => ({ ...c, id: `${id}-${i}` })),
  };
}
const d = (year: number, month: number, day: number): GameDate => ({ year, month, day });

const town = ent('Thornwall', TYPE_IDS.location);
const market = ent('Thornwall Market', TYPE_IDS.location, { parentId: town.id });
const tavern = ent('The Gilded Goose', TYPE_IDS.location, { parentId: market.id });
const greymarch = ent('Greymarch', TYPE_IDS.location);
const circle = ent('Iron Circle', TYPE_IDS.faction);
const varric = ent('Varric', TYPE_IDS.character, {
  aliases: ['The Grey Duke'],
  values: { 'f-location': ref(town.id), 'f-life': txt('Alive'), 'f-factions': [ref(circle.id)] },
});
const marty = ent('Marty', TYPE_IDS.character, { values: { 'f-life': txt('Dead'), 'f-location': ref(tavern.id) } });
const entities = [town, market, tavern, greymarch, circle, varric, marty];

describe('calendar', () => {
  it('orders dates across months and years', () => {
    expect(compareDates(cal, d(1492, 0, 30), d(1492, 2, 1))).toBeLessThan(0);
    expect(compareDates(cal, d(1493, 0, 1), d(1492, 16, 30))).toBeGreaterThan(0);
    expect(toOrdinal(cal, d(1492, 1, 1)) - toOrdinal(cal, d(1492, 0, 30))).toBe(1);
  });
  it('formats regular and festival days', () => {
    expect(formatDate(cal, d(1492, 0, 5))).toBe('5 Hammer, 1492 DR');
    expect(formatDate(cal, d(1492, 1, 1))).toBe('Midwinter, 1492 DR');
  });
  it('festival days do not shift the week', () => {
    expect(weekdayOf(cal, d(1492, 1, 1))).toBeNull();
    expect(weekdayOf(cal, d(1492, 2, 1))).toBe(weekdayOf(cal, d(1492, 0, 1)));
  });
});

describe('derive', () => {
  it('applies changes in in-world order regardless of entry order', () => {
    const later = entry('s2', d(1492, 3, 10), [{ entityId: varric.id, fieldId: 'f-location', op: 'set', from: ref(greymarch.id), to: ref(tavern.id) }]);
    const earlier = entry('s1', d(1492, 3, 1), [{ entityId: varric.id, fieldId: 'f-location', op: 'set', from: ref(town.id), to: ref(greymarch.id) }]);
    const r = derive(cal, types, entities, [later, earlier]);
    expect(r.current.get(varric.id)!['f-location']).toEqual(ref(tavern.id));
    expect(r.conflicts.size).toBe(0);
    expect(r.history.get(`${varric.id}:f-location`)!.map((h) => h.entry.id)).toEqual(['s1', 's2']);
  });

  it('flags a later change made invalid by a backdated entry, and only that one', () => {
    const s1 = entry('s1', d(1492, 3, 10), [{ entityId: varric.id, fieldId: 'f-location', op: 'set', from: ref(town.id), to: ref(greymarch.id) }]);
    expect(derive(cal, types, entities, [s1]).conflicts.size).toBe(0);
    // Backdated: Varric moves to the tavern before s1. s1's recorded "from Thornwall" is now wrong.
    const back = entry('back', d(1492, 3, 2), [{ entityId: varric.id, fieldId: 'f-location', op: 'set', from: ref(town.id), to: ref(tavern.id) }]);
    const r = derive(cal, types, entities, [s1, back]);
    expect([...r.conflicts.keys()]).toEqual(['s1-0']);
    expect(r.conflictCount.get('s1')).toBe(1);
    expect(r.conflictCount.get('back')).toBeUndefined();
    expect(r.conflicts.get('s1-0')).toMatch(/Thornwall.*The Gilded Goose/);
  });

  it('handles multi-valued add/remove with conflicts', () => {
    const s = entry('s', d(1492, 4, 1), [
      { entityId: varric.id, fieldId: 'f-factions', op: 'add', from: null, to: ref(circle.id) },
      { entityId: varric.id, fieldId: 'f-factions', op: 'remove', from: null, to: ref(circle.id) },
      { entityId: varric.id, fieldId: 'f-factions', op: 'remove', from: null, to: ref(circle.id) },
    ]);
    const r = derive(cal, types, entities, [s]);
    expect(r.conflicts.has('s-0')).toBe(true); // already a member
    expect(r.conflicts.has('s-1')).toBe(false);
    expect(r.conflicts.has('s-2')).toBe(true); // no longer a member
    expect(r.current.get(varric.id)!['f-factions']).toEqual([]);
  });

  it('accepts written one-off values', () => {
    const s = entry('s', d(1492, 4, 1), [{ entityId: marty.id, fieldId: 'f-life', op: 'set', from: txt('Dead'), to: txt('Lich-touched') }]);
    const r = derive(cal, types, entities, [s]);
    expect(r.current.get(marty.id)!['f-life']).toEqual(txt('Lich-touched'));
    expect(r.conflicts.size).toBe(0);
  });

  it('valueBefore accounts for earlier changes in the same draft entry', () => {
    const draft = entry('draft', d(1492, 5, 1), [
      { entityId: marty.id, fieldId: 'f-life', op: 'set', from: txt('Dead'), to: txt('Undead') },
      { entityId: marty.id, fieldId: 'f-life', op: 'set', from: null, to: null },
    ]);
    expect(valueBefore(cal, types, entities, [], draft, 0, marty.id, 'f-life')).toEqual(txt('Dead'));
    expect(valueBefore(cal, types, entities, [], draft, 1, marty.id, 'f-life')).toEqual(txt('Undead'));
  });

  it('flags changes to deleted entries', () => {
    const s = entry('s', d(1492, 4, 1), [{ entityId: 'gone', fieldId: 'f-life', op: 'set', from: null, to: txt('Dead') }]);
    expect(derive(cal, types, entities, [s]).conflicts.get('s-0')).toMatch(/deleted/);
  });
});

describe('location presence', () => {
  it('is recursive through sub-locations', () => {
    const r = derive(cal, types, entities, []);
    const conns = connections(types, entities, r.current);
    expect([...descendants(entities, town.id)].sort()).toEqual([market.id, tavern.id].sort());
    const here = presentAt(entities, conns, town.id).map((c) => c.entity.name).sort();
    expect(here).toEqual(['Marty', 'Varric']);
    expect(presentAt(entities, conns, market.id).map((c) => c.entity.name)).toEqual(['Marty']);
    expect(presentAt(entities, conns, greymarch.id)).toEqual([]);
  });
  it('survives parent cycles', () => {
    const a = ent('A', TYPE_IDS.location, { parentId: 'b' });
    const b = ent('B', TYPE_IDS.location, { parentId: 'a' });
    expect([...descendants([a, b], 'a')]).toEqual(['b']);
  });
  it('faction members come from current tracked state', () => {
    const s = entry('s', d(1492, 4, 1), [{ entityId: marty.id, fieldId: 'f-factions', op: 'add', from: null, to: ref(circle.id) }]);
    const r = derive(cal, types, entities, [s]);
    const members = connections(types, entities, r.current).get(circle.id)!.map((c) => c.entity.name).sort();
    expect(members).toEqual(['Marty', 'Varric']);
  });
});

describe('reference detection', () => {
  it('matches whole names case-insensitively, longest first, ignoring aliases', () => {
    const text = 'varric met the Grey Duke at Thornwall Market, then left Thornwall. Varric’s sword. Greymarchers no.';
    expect(detectReferences(text, entities)).toEqual([varric.id, market.id, town.id]);
  });
  it('excludes itself and partial words', () => {
    expect(detectReferences('Marty and Martyr', entities, marty.id)).toEqual([]);
    expect(detectReferences('Varricson', entities)).toEqual([]);
  });
  it("handles possessives", () => {
    expect(detectReferences("Marty's grave", entities)).toEqual([marty.id]);
  });
});

describe('search', () => {
  it('matches names and aliases by substring, prefix ranked first', () => {
    const hits = searchEntities(entities, 'thorn').map((h) => h.entity.name);
    expect(hits).toEqual(['Thornwall', 'Thornwall Market']);
    const alias = searchEntities(entities, 'grey duke');
    expect(alias[0].entity.name).toBe('Varric');
    expect(alias[0].viaAlias).toBe('The Grey Duke');
    expect(searchEntities(entities, 'xyz')).toEqual([]);
  });
});
