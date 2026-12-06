// Upgrades stored data to the current layout. Pure function so it is shared by the
// database (on startup) and by JSON import, and can be unit tested.
import { TYPE_IDS } from './defaults';
import type { EntityType, Entity, FieldDef, TimelineEntry } from './types';

export const SCHEMA_VERSION = 2;

function fieldUsed(fieldId: string, typeId: string, entities: Entity[], timeline: TimelineEntry[]): boolean {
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

/** v1 -> v2: multi-target ref fields, carriers (location may be a group/character), pronouns. */
export function migrateTypes(
  input: EntityType[],
  entities: Entity[],
  timeline: TimelineEntry[],
  fromVersion: number,
): EntityType[] {
  const types: EntityType[] = structuredClone(input);
  if (fromVersion >= 2) return types;

  for (const t of types) {
    for (const f of t.fields) {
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
