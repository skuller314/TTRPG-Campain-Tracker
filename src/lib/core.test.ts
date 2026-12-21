import { describe, expect, it } from 'vitest';
import { compareDates, formatDate, toOrdinal, weekdayOf } from './calendar';
import { DEFAULT_CALENDAR as cal } from './calendar';
import { defaultTypes, TYPE_IDS } from './defaults';
import { connections, derive, deriveBefore, descendants, presentAt } from './derive';
import { migrate, type OldTimelineEntry } from './migrate';
import { packBackup, unpackBackup } from './backup';
import { nextLabel } from './maps';
import { detectReferences, findMentions } from './references';
import { searchEntities } from './search';
import { entryRefs, entryText, mapRefs, type MapDoc, type Pin, type Block, type Change, type Entity, type EntityType, type GameDate, type Thread, type TimelineEntry, type Value } from './types';

const types = defaultTypes();
let n = 0;
function ent(name: string, typeId: string, extra: Partial<Entity> = {}): Entity {
  return { id: name.toLowerCase().replace(/\W+/g, '-'), typeId, name, aliases: [], prose: '', values: {}, refs: [], createdAt: n++, updatedAt: 0, ...extra };
}
const ref = (id: string): Value => ({ t: 'ref', id });
const txt = (v: string): Value => ({ t: 'text', v });
function entry(id: string, date: GameDate, changes: Omit<Change, 'id'>[], order = 0): TimelineEntry {
  return {
    id, kind: 'session', sessionName: id, date, order, createdAt: n++, updatedAt: 0,
    blocks: [{ id: `${id}-p0`, text: id, threadIds: [], known: true, refs: [] }],
    changes: changes.map((c, i) => ({ ...c, id: `${id}-${i}` })),
    threadChanges: [],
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

  it('deriveBefore accounts for earlier changes in the same draft entry', () => {
    const draft = entry('draft', d(1492, 5, 1), [
      { entityId: marty.id, fieldId: 'f-life', op: 'set', from: txt('Dead'), to: txt('Undead') },
      { entityId: marty.id, fieldId: 'f-life', op: 'set', from: null, to: null },
    ]);
    const lifeBefore = (i: number) => deriveBefore(cal, types, entities, [], [], draft, 'change', i).current.get(marty.id)!['f-life'];
    expect(lifeBefore(0)).toEqual(txt('Dead'));
    expect(lifeBefore(1)).toEqual(txt('Undead'));
  });

  it('flags changes to deleted entries', () => {
    const s = entry('s', d(1492, 4, 1), [{ entityId: 'gone', fieldId: 'f-life', op: 'set', from: null, to: txt('Dead') }]);
    expect(derive(cal, types, entities, [s]).conflicts.get('s-0')).toMatch(/deleted/);
  });
});

describe('location presence', () => {
  it('is recursive through sub-locations', () => {
    const r = derive(cal, types, entities, []);
    expect([...descendants(entities, town.id)].sort()).toEqual([market.id, tavern.id].sort());
    const here = presentAt(entities, r.where, town.id).map((p) => p.entity.name).sort();
    expect(here).toEqual(['Marty', 'Varric']);
    expect(presentAt(entities, r.where, market.id).map((p) => p.entity.name)).toEqual(['Marty']);
    expect(presentAt(entities, r.where, greymarch.id)).toEqual([]);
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

describe('groups and carried items move together', () => {
  const party = ent('The Party', TYPE_IDS.group, { values: { 'f-grouploc': ref(town.id) } });
  const ana = ent('Ana', TYPE_IDS.character, { values: { 'f-location': ref(party.id) } });
  const bo = ent('Bo', TYPE_IDS.character, { values: { 'f-location': ref(party.id) } });
  const sword = ent('Sunblade', TYPE_IDS.item, { values: { 'f-itemloc': ref(ana.id) } });
  const all = [...entities, party, ana, bo, sword];
  const move = entry('move', d(1492, 5, 1), [{ entityId: party.id, fieldId: 'f-grouploc', op: 'set', from: ref(town.id), to: ref(greymarch.id) }]);

  it('members and their items resolve to the group\'s place', () => {
    const r = derive(cal, types, all, []);
    expect(r.where.get(ana.id)).toEqual({ place: town.id, via: [party.id] });
    expect(r.where.get(sword.id)).toEqual({ place: town.id, via: [ana.id, party.id] });
    expect(presentAt(all, r.where, town.id).map((p) => p.entity.name).sort()).toEqual(
      ['Ana', 'Bo', 'Marty', 'Sunblade', 'The Party', 'Varric'],
    );
    expect(r.withThem.get(party.id)!.sort()).toEqual([ana.id, bo.id].sort());
    expect(r.withThem.get(ana.id)).toEqual([sword.id]);
  });

  it('one group move moves everyone, recorded in each history as indirect', () => {
    const r = derive(cal, types, all, [move]);
    expect(r.where.get(bo.id)!.place).toBe(greymarch.id);
    expect(r.where.get(sword.id)!.place).toBe(greymarch.id);
    expect(r.whereHistory.get(bo.id)).toEqual([{ entry: move, where: { place: greymarch.id, via: [party.id] }, direct: false }]);
    expect(r.whereHistory.get(party.id)![0].direct).toBe(true);
    expect(r.whereHistory.get(varric.id)).toBeUndefined();
  });

  it('leaving the group is one change; items stay with their carrier', () => {
    const leave = entry('leave', d(1492, 5, 5), [{ entityId: ana.id, fieldId: 'f-location', op: 'set', from: ref(party.id), to: ref(tavern.id) }]);
    const back = entry('back', d(1492, 5, 9), [{ entityId: party.id, fieldId: 'f-grouploc', op: 'set', from: ref(greymarch.id), to: ref(town.id) }]);
    const r = derive(cal, types, all, [move, leave, back]);
    expect(r.conflicts.size).toBe(0);
    expect(r.where.get(ana.id)).toEqual({ place: tavern.id, via: [] });
    expect(r.where.get(sword.id)).toEqual({ place: tavern.id, via: [ana.id] }); // still on Ana
    expect(r.where.get(bo.id)).toEqual({ place: town.id, via: [party.id] });
    expect(r.whereHistory.get(ana.id)!.map((w) => w.entry.id)).toEqual(['move', 'leave']);
  });

  it('flags a change that creates a loop', () => {
    const loop = entry('loop', d(1492, 5, 2), [{ entityId: party.id, fieldId: 'f-grouploc', op: 'set', from: ref(town.id), to: ref(ana.id) }]);
    const r = derive(cal, types, all, [loop]);
    expect(r.conflicts.get('loop-0')).toMatch(/loop/);
    expect(r.where.get(bo.id)!.cycle).toBe(true);
  });

  it('as-of cutoff applies only entries on or before the date', () => {
    const leave = entry('leave', d(1492, 5, 5), [{ entityId: ana.id, fieldId: 'f-location', op: 'set', from: ref(party.id), to: ref(tavern.id) }]);
    const before = derive(cal, types, all, [move, leave], { cutoff: d(1492, 5, 4) });
    expect([...before.included]).toEqual(['move']);
    expect(before.where.get(ana.id)!.place).toBe(greymarch.id);
    const same = derive(cal, types, all, [move, leave], { cutoff: d(1492, 5, 5) });
    expect(same.where.get(ana.id)!.place).toBe(tavern.id); // end of that day
    const start = derive(cal, types, all, [move, leave], { cutoff: d(1400, 0, 1) });
    expect(start.where.get(ana.id)!.place).toBe(town.id);
  });
});

const migrateTypesFrom1 = (types: EntityType[], entities: Entity[] = []) => migrate({ types, entities, timeline: [], drafts: [] }, 1).types;

describe('migration v1 -> v2', () => {
  it('converts single targets, adds pronouns, folds unused group/holder fields', () => {
    const v1 = defaultTypes().map((t) => ({
      ...t,
      fields: t.fields.map((f) => {
        const { refTypeIds, ...rest } = f;
        return refTypeIds ? { ...rest, refTypeId: refTypeIds[0] } : rest;
      }),
    }));
    v1.find((t) => t.id === TYPE_IDS.character)!.fields = v1
      .find((t) => t.id === TYPE_IDS.character)!
      .fields.filter((f) => f.id !== 'f-pronouns')
      .concat([{ id: 'f-group', name: 'Group', kind: 'ref', tracked: true, multi: false, refTypeId: TYPE_IDS.group }]);
    const out = migrateTypesFrom1(v1 as EntityType[]);
    const ch = out.find((t) => t.id === TYPE_IDS.character)!;
    expect(ch.fields.some((f) => f.id === 'f-pronouns')).toBe(true);
    expect(ch.fields.some((f) => f.id === 'f-group')).toBe(false);
    expect(ch.fields.find((f) => f.id === 'f-location')!.refTypeIds).toEqual([TYPE_IDS.location, TYPE_IDS.group]);
    expect(out.every((t) => t.fields.every((f) => !('refTypeId' in f)))).toBe(true);
  });
  it('keeps a field that already holds data', () => {
    const v1 = defaultTypes();
    v1[0].fields.push({ id: 'f-group', name: 'Group', kind: 'ref', tracked: true, multi: false, refTypeIds: [TYPE_IDS.group] });
    const used = ent('X', TYPE_IDS.character, { values: { 'f-group': ref('g') } });
    expect(migrateTypesFrom1(v1, [used])[0].fields.some((f) => f.id === 'f-group')).toBe(true);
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

describe('threads and beats', () => {
  const widower: Thread = {
    id: 'th-w', title: "The Widower's Vengeance", premise: '', status: 'Seeded',
    sides: [{ entityId: marty.id, motivation: 'Find his wife’s killer' }], createdAt: 0, updatedAt: 0,
  };
  const circle2: Thread = { id: 'th-c', title: 'The Iron Circle Rises', premise: '', status: 'Simmering', sides: [], createdAt: 0, updatedAt: 0 };
  const threads = [widower, circle2];
  const blk = (id: string, text: string, threadIds: string[], known: boolean): Block => ({ id, text, threadIds, known, refs: [] });
  const s1: TimelineEntry = {
    ...entry('s1', d(1492, 3, 3), []),
    blocks: [
      blk('b1', 'Marty asked the party for help.', ['th-w'], true),
      blk('b2', 'Unrelated shopping trip.', [], true),
      blk('b3', 'The ledger ties the killer to the Iron Circle.', ['th-w', 'th-c'], true),
    ],
    threadChanges: [{ id: 'tc1', threadId: 'th-w', op: 'status', from: 'Seeded', to: 'Active' }],
  };
  const ev: TimelineEntry = {
    ...entry('ev', d(1492, 3, 5), []),
    kind: 'event',
    blocks: [blk('b4', 'Varric swears vengeance on the party.', ['th-w'], false)],
    threadChanges: [{ id: 'tc2', threadId: 'th-w', op: 'addSide', entityId: varric.id, to: 'Make the party pay' }],
  };
  const s2: TimelineEntry = {
    ...entry('s2', d(1492, 3, 9), []),
    blocks: [blk('b5', 'Marty gives up the hunt.', ['th-w'], true)],
    threadChanges: [
      { id: 'tc3', threadId: 'th-w', op: 'motivation', entityId: marty.id, from: 'Find his wife’s killer', to: 'Leave town' },
      { id: 'tc4', threadId: 'th-w', op: 'motivation', entityId: circle.id, from: null, to: 'x' },
    ],
  };

  it('collects only tagged paragraphs, in in-world order, shared across threads', () => {
    const r = derive(cal, types, entities, [s2, ev, s1], { threads });
    const w = r.threads.get('th-w')!;
    expect(w.beats.map((b) => b.block.id)).toEqual(['b1', 'b3', 'b4', 'b5']);
    expect(r.threads.get('th-c')!.beats.map((b) => b.block.id)).toEqual(['b3']);
    // the same block object is shared, so known/unknown is the same in both threads
    expect(w.beats[1].block).toBe(r.threads.get('th-c')!.beats[0].block);
    expect(w.lastTouched?.id).toBe('s2');
  });

  it('tracks status, sides and changing motivations over time (and as of a date)', () => {
    const now = derive(cal, types, entities, [s1, ev, s2], { threads });
    const w = now.threads.get('th-w')!;
    expect(w.status).toBe('Active');
    expect([...w.sides.entries()]).toEqual([
      [marty.id, 'Leave town'],
      [varric.id, 'Make the party pay'],
    ]);
    expect(now.conflicts.get('tc4')).toMatch(/not a side/);
    expect(now.conflictCount.get('s2')).toBe(1);

    const before = derive(cal, types, entities, [s1, ev, s2], { threads, cutoff: d(1492, 3, 6) });
    const wb = before.threads.get('th-w')!;
    expect(wb.sides.get(marty.id)).toBe('Find his wife’s killer');
    expect(wb.sides.get(varric.id)).toBe('Make the party pay');
    expect(wb.beats.map((b) => b.block.id)).toEqual(['b1', 'b3', 'b4']);
  });

  it('flags stale "from" values and removal of absent sides', () => {
    const bad: TimelineEntry = {
      ...entry('bad', d(1492, 3, 10), []),
      threadChanges: [
        { id: 'x1', threadId: 'th-w', op: 'status', from: 'Seeded', to: 'Resolved' },
        { id: 'x2', threadId: 'th-w', op: 'removeSide', entityId: town.id },
        { id: 'x3', threadId: 'gone', op: 'status', from: null, to: 'Active' },
      ],
    };
    const r = derive(cal, types, entities, [s1, bad], { threads });
    expect(r.conflicts.get('x1')).toMatch(/Active/);
    expect(r.conflicts.get('x2')).toMatch(/not a side/);
    expect(r.conflicts.get('x3')).toMatch(/deleted/);
  });

  it('deriveBefore gives a thread just before a change in a draft', () => {
    const before = (i: number) => deriveBefore(cal, types, entities, [s1, ev], threads, s2, 'threadChange', i).threads.get('th-w')!;
    expect(before(1).sides.get(marty.id)).toBe('Leave town');
    expect(before(0).sides.get(marty.id)).toBe('Find his wife’s killer');
  });
});

describe('migration v2 -> v3 (summaries become paragraphs only)', () => {
  const old = (extra: Partial<OldTimelineEntry>): OldTimelineEntry => ({
    id: 'o', kind: 'event', sessionName: '', date: d(1492, 0, 1), order: 0, changes: [], createdAt: 0, updatedAt: 0, ...extra,
  });
  const up = (timeline: OldTimelineEntry[]) => migrate({ types, entities, timeline, drafts: [] }, 2).timeline;

  it('splits an old summary on blank lines and keeps only the references that were saved', () => {
    // Varric is named but was not saved as a reference (he was added later): no retroactive link.
    const [e] = up([old({ summary: 'Marty arrives.\n\nVarric\nwatches.\n\n\nThornwall sleeps.', refs: [marty.id, town.id] })]);
    expect(e.blocks.map((b) => b.text)).toEqual(['Marty arrives.', 'Varric\nwatches.', 'Thornwall sleeps.']);
    expect(e.blocks[0]).toMatchObject({ id: 'o-p0', threadIds: [], known: false, refs: [marty.id] });
    expect(e.blocks.map((b) => b.refs)).toEqual([[marty.id], [], [town.id]]);
    expect(entryText(e)).toBe('Marty arrives.\n\nVarric\nwatches.\n\nThornwall sleeps.');
    expect(e.threadChanges).toEqual([]);
    expect('summary' in e || 'refs' in e).toBe(false);
  });

  it('keeps a saved reference whose name no longer appears (renamed since)', () => {
    const [e] = up([old({ summary: 'Old Name was here.', refs: [greymarch.id] })]);
    expect(entryRefs(e)).toEqual([greymarch.id]);
  });

  it('keeps paragraphs that already have references, and upgrades drafts too', () => {
    const blocks = [{ id: 'b', text: 'Marty and Varric.', threadIds: ['t'], known: true, refs: [marty.id] }];
    const entry = old({ summary: 'Marty and Varric.', refs: [marty.id, varric.id], blocks });
    const out = migrate({ types, entities, timeline: [entry], drafts: [{ id: 'o', kind: 'timeline', isNew: false, data: entry as TimelineEntry, updatedAt: 0 }] }, 2);
    expect(out.timeline[0].blocks[0].refs).toEqual([marty.id, varric.id]);
    expect(out.drafts[0].kind === 'timeline' && 'summary' in out.drafts[0].data).toBe(false);
  });
});

describe('maps', () => {
  const key = (label: string): Pin => ({ id: label, kind: 'key', x: 0, y: 0, label, title: '', text: '', refs: [] });
  it('suggests the next key label after the last one added', () => {
    expect(nextLabel([])).toBe('1');
    expect(nextLabel([key('1'), key('2')])).toBe('3');
    expect(nextLabel([key('9')])).toBe('10');
    expect(nextLabel([key('C')])).toBe('D');
    expect(nextLabel([key('Z')])).toBe('AA');
    expect(nextLabel([key('AZ')])).toBe('BA');
    expect(nextLabel([key('b')])).toBe('c');
    expect(nextLabel([key('B7')])).toBe('B8');
    expect(nextLabel([key('1'), { id: 'p', kind: 'place', x: 0, y: 0, entityId: 'e' }])).toBe('2');
  });
  it('rolls up the entries named in room notes', () => {
    const map: MapDoc = {
      id: 'm', locationId: town.id, createdAt: 0, updatedAt: 0,
      pins: [{ ...key('A'), refs: [varric.id] } as Pin, { ...key('B'), refs: [varric.id, circle.id] } as Pin],
    };
    expect(mapRefs(map)).toEqual([varric.id, circle.id]);
  });
  it('finds where names occur, for linking text', () => {
    expect(findMentions('Varric meets Marty at Thornwall Market.', entities)).toEqual([
      { id: varric.id, start: 0, end: 6 },
      { id: marty.id, start: 13, end: 18 },
      { id: market.id, start: 22, end: 38 },
    ]);
  });
});

describe('backups', () => {
  it('round-trips campaign data and images byte-for-byte in a zip', () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 0, 255, 1, 2]);
    const img = { id: 'm1', name: 'Crypt Level 1.PNG', type: 'image/png', width: 800, height: 600, bytes };
    const zip = packBackup({ format: 'ttrpg-campaign-tracker', version: 5 }, [img]);
    const out = unpackBackup(zip);
    expect((out.data as { version: number }).version).toBe(5);
    expect(out.images).toHaveLength(1);
    expect(out.images[0]).toMatchObject({ id: 'm1', name: 'Crypt Level 1.PNG', type: 'image/png', width: 800, height: 600 });
    expect([...out.images[0].bytes]).toEqual([...bytes]);
  });
  it('still reads a plain JSON backup from older versions', () => {
    const json = new TextEncoder().encode(JSON.stringify({ format: 'ttrpg-campaign-tracker', version: 3 }));
    expect(unpackBackup(json)).toEqual({ data: { format: 'ttrpg-campaign-tracker', version: 3 }, images: [] });
  });
});
