// D&D 5.5e (2024) flavoured starting types. Everything here is editable in Setup.
import type { EntityType } from './types';

export const TYPE_IDS = {
  character: 'type-character',
  location: 'type-location',
  faction: 'type-faction',
  item: 'type-item',
  group: 'type-group',
} as const;

export function defaultTypes(): EntityType[] {
  return [
    {
      id: TYPE_IDS.character,
      name: 'Character',
      plural: 'Characters',
      hierarchical: false,
      order: 0,
      fields: [
        { id: 'f-species', name: 'Species', kind: 'text', tracked: false, multi: false },
        { id: 'f-class', name: 'Class', kind: 'text', tracked: false, multi: false },
        {
          id: 'f-pronouns',
          name: 'Pronouns',
          kind: 'choice',
          tracked: false,
          multi: false,
          options: ['she/her', 'he/him', 'they/them'],
        },
        { id: 'f-role', name: 'Role', kind: 'text', tracked: false, multi: false },
        {
          id: 'f-life',
          name: 'Life',
          kind: 'choice',
          tracked: true,
          multi: false,
          options: ['Alive', 'Dead', 'Undead', 'Missing', 'Unknown'],
        },
        {
          id: 'f-location',
          name: 'Location',
          kind: 'ref',
          tracked: true,
          multi: false,
          refTypeIds: [TYPE_IDS.location, TYPE_IDS.group],
          isLocation: true,
        },
        { id: 'f-factions', name: 'Factions', kind: 'ref', tracked: true, multi: true, refTypeIds: [TYPE_IDS.faction] },
        {
          id: 'f-attitude',
          name: 'Attitude',
          kind: 'choice',
          tracked: true,
          multi: false,
          options: ['Friendly', 'Indifferent', 'Hostile'],
        },
      ],
    },
    {
      id: TYPE_IDS.location,
      name: 'Location',
      plural: 'Locations',
      hierarchical: true,
      order: 1,
      fields: [
        { id: 'f-loctype', name: 'Kind', kind: 'text', tracked: false, multi: false },
        { id: 'f-control', name: 'Controlled by', kind: 'ref', tracked: true, multi: false, refTypeIds: [TYPE_IDS.faction] },
        {
          id: 'f-locstate',
          name: 'Condition',
          kind: 'choice',
          tracked: true,
          multi: false,
          options: ['Thriving', 'Normal', 'Troubled', 'Besieged', 'Ruined', 'Abandoned'],
        },
      ],
    },
    {
      id: TYPE_IDS.faction,
      name: 'Faction',
      plural: 'Factions',
      hierarchical: false,
      order: 2,
      fields: [
        { id: 'f-goal', name: 'Goal', kind: 'text', tracked: false, multi: false },
        { id: 'f-leader', name: 'Leader', kind: 'ref', tracked: true, multi: false, refTypeIds: [TYPE_IDS.character] },
        { id: 'f-base', name: 'Base', kind: 'ref', tracked: true, multi: false, refTypeIds: [TYPE_IDS.location] },
        {
          id: 'f-standing',
          name: 'Standing with party',
          kind: 'choice',
          tracked: true,
          multi: false,
          options: ['Allied', 'Friendly', 'Neutral', 'Wary', 'Hostile'],
        },
      ],
    },
    {
      id: TYPE_IDS.item,
      name: 'Item',
      plural: 'Items',
      hierarchical: false,
      order: 3,
      fields: [
        {
          id: 'f-rarity',
          name: 'Rarity',
          kind: 'choice',
          tracked: false,
          multi: false,
          options: ['Common', 'Uncommon', 'Rare', 'Very Rare', 'Legendary', 'Artifact'],
        },
        { id: 'f-owner', name: 'Owner', kind: 'ref', tracked: false, multi: false, refTypeIds: [TYPE_IDS.character, TYPE_IDS.faction] },
        {
          id: 'f-itemloc',
          name: 'Location',
          kind: 'ref',
          tracked: true,
          multi: false,
          refTypeIds: [TYPE_IDS.location, TYPE_IDS.character, TYPE_IDS.group, TYPE_IDS.item],
          isLocation: true,
        },
      ],
    },
    {
      id: TYPE_IDS.group,
      name: 'Group',
      plural: 'Groups',
      hierarchical: false,
      order: 4,
      fields: [
        {
          id: 'f-grouploc',
          name: 'Location',
          kind: 'ref',
          tracked: true,
          multi: false,
          refTypeIds: [TYPE_IDS.location, TYPE_IDS.group],
          isLocation: true,
        },
      ],
    },
  ];
}
