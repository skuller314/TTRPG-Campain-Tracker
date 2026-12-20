// Upgrades stored data to the current layout. Pure functions, shared by the database (on startup)
// and by import, so old backups keep working. Each step upgrades from one version to the next.
import { TYPE_IDS } from './defaults';
import { detectReferences } from './references';
import type { Block, Draft, Entity, EntityType, FieldDef, TimelineEntry } from './types';

export const SCHEMA_VERSION = 3;

/** A field as stored before v2, when a ref field had a single target type. */
type OldFieldDef = FieldDef & { refTypeId?: string };

type OldBlock = Omit<Block, 'refs'> & { refs?: string[] };

/** A timeline entry as stored before v3: one summary text, refs for the whole entry, optional blocks. */
export type OldTimelineEntry = Omit<TimelineEntry, 'blocks' | 'threadChanges'> & {
  summary?: string;
  refs?: string[];
  blocks?: OldBlock[];
  threadChanges?: TimelineEntry['threadChanges'];
};

export interface Stored {
  types: EntityType[];
  entities: Entity[];
  timeline: OldTimelineEntry[];
  drafts: Draft[];
}

export interface Upgraded {
  types: EntityType[];
  timeline: TimelineEntry[];
  drafts: Draft[];
}

export function migrate(data: Stored, fromVersion: number): Upgraded {
  let types = data.types;
  if (fromVersion < 2) types = typesToV2(data.types, data.entities, data.timeline);
  if (fromVersion >= 3) return { types, timeline: data.timeline as TimelineEntry[], drafts: data.drafts };
  return {
    types,
    timeline: data.timeline.map((t) => entryToV3(t, data.entities)),
    drafts: data.drafts.map((d) => (d.kind === 'timeline' ? { ...d, data: entryToV3(d.data, data.entities) } : d)),
  };
}

// ---- v2 -> v3: an entry's summary is stored only as paragraphs, each with its own references.

function entryToV3(old: OldTimelineEntry, entities: Entity[]): TimelineEntry {
  const { summary = '', refs: saved = [], blocks: oldBlocks, threadChanges = [], ...rest } = old;
  const parts: OldBlock[] = oldBlocks?.length ? oldBlocks : splitSummary(old.id, old.kind, summary);
  // Paragraphs without references get the saved ones that their text names. Nothing new is
  // detected: references only ever change when someone edits and commits the text.
  const blocks: Block[] = parts.map((b) => ({
    ...b,
    refs: b.refs ?? detectReferences(b.text, entities).filter((id) => saved.includes(id)),
  }));
  // A saved reference no paragraph names any more (the entry was renamed since) stays on the first.
  const covered = new Set(blocks.flatMap((b) => b.refs));
  const missing = saved.filter((id) => !covered.has(id));
  if (missing.length) blocks[0] = { ...blocks[0], refs: [...blocks[0].refs, ...missing] };
  return { ...rest, blocks, threadChanges };
}

/** Old summaries are split into paragraphs on blank lines. */
function splitSummary(id: string, kind: TimelineEntry['kind'], summary: string): OldBlock[] {
  const parts = summary.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return (parts.length ? parts : ['']).map((text, i) => ({ id: `${id}-p${i}`, text, threadIds: [], known: kind === 'session' }));
}

// ---- v1 -> v2: multi-target ref fields, carriers (location may be a group/character), pronouns.

function fieldUsed(fieldId: string, typeId: string, entities: Entity[], timeline: OldTimelineEntry[]): boolean {
  const vals = entities.some((e) => {
    if (e.typeId !== typeId) return false;
    const v = e.values[fieldId];
    return v != null && !(Array.isArray(v) && v.length === 0);
  });
  return vals || timeline.some((t) => t.changes.some((c) => c.fieldId === fieldId));
}

function addTargets(f: FieldDef | undefined, ids: string[], types: EntityType[]) {
  if (!f || f.kind !== 'ref') return;
  const existing = new Set(f.refTypeIds ?? []);
  if (!existing.size) return; // "any type" already allows everything
  for (const id of ids) if (types.some((t) => t.id === id)) existing.add(id);
  f.refTypeIds = [...existing];
}

function typesToV2(input: EntityType[], entities: Entity[], timeline: OldTimelineEntry[]): EntityType[] {
  const types: EntityType[] = structuredClone(input);

  for (const t of types) {
    for (const f of t.fields as OldFieldDef[]) {
      if (f.refTypeId && !f.refTypeIds) f.refTypeIds = [f.refTypeId];
      delete f.refTypeId;
    }
  }

  const character = types.find((t) => t.id === TYPE_IDS.character);
  if (character) {
    if (!character.fields.some((f) => f.id === 'f-pronouns')) {
      const at = character.fields.findIndex((f) => f.id === 'f-class') + 1 || character.fields.length;
      character.fields.splice(at, 0, {
        id: 'f-pronouns',
        name: 'Pronouns',
        kind: 'choice',
        tracked: false,
        multi: false,
        options: ['she/her', 'he/him', 'they/them'],
      });
    }
    addTargets(character.fields.find((f) => f.id === 'f-location'), [TYPE_IDS.group], types);
    // Group membership is now "Location: with the group". Drop the old field only if unused.
    if (!fieldUsed('f-group', character.id, entities, timeline)) {
      character.fields = character.fields.filter((f) => f.id !== 'f-group');
    }
  }

  const item = types.find((t) => t.id === TYPE_IDS.item);
  if (item) {
    addTargets(item.fields.find((f) => f.id === 'f-itemloc'), [TYPE_IDS.character, TYPE_IDS.group, TYPE_IDS.item], types);
    if (!fieldUsed('f-holder', item.id, entities, timeline)) {
      item.fields = item.fields.filter((f) => f.id !== 'f-holder');
    }
    if (!item.fields.some((f) => f.id === 'f-owner')) {
      const at = item.fields.findIndex((f) => f.id === 'f-rarity') + 1 || 0;
      item.fields.splice(at, 0, {
        id: 'f-owner',
        name: 'Owner',
        kind: 'ref',
        tracked: false,
        multi: false,
        refTypeIds: [TYPE_IDS.character, TYPE_IDS.faction].filter((id) => types.some((t) => t.id === id)),
      });
    }
  }

  const group = types.find((t) => t.id === TYPE_IDS.group);
  if (group) addTargets(group.fields.find((f) => f.id === 'f-grouploc'), [TYPE_IDS.group], types);

  return types;
}
