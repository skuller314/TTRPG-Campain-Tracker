import Dexie, { type EntityTable } from 'dexie';
import { DEFAULT_CALENDAR } from './calendar';
import { defaultTypes } from './defaults';
import type { Entity, EntityType, Settings, TimelineEntry } from './types';

export class CampaignDB extends Dexie {
  types!: EntityTable<EntityType, 'id'>;
  entities!: EntityTable<Entity, 'id'>;
  timeline!: EntityTable<TimelineEntry, 'id'>;
  settings!: EntityTable<Settings, 'id'>;

  constructor(name = 'campaign-tracker') {
    super(name);
    this.version(1).stores({
      types: 'id, order',
      entities: 'id, typeId, name, *refs',
      timeline: 'id, *refs',
      settings: 'id',
    });
  }
}

export const db = new CampaignDB();

export async function ensureSeeded(d: CampaignDB = db): Promise<void> {
  await d.transaction('rw', d.types, d.settings, async () => {
    if (!(await d.settings.get('main'))) {
      await d.settings.put({ id: 'main', campaignName: 'My Campaign', calendar: DEFAULT_CALENDAR });
    }
    if ((await d.types.count()) === 0) await d.types.bulkPut(defaultTypes());
  });
}

export interface ExportFile {
  format: 'ttrpg-campaign-tracker';
  version: 1;
  exportedAt: string;
  settings: Settings;
  types: EntityType[];
  entities: Entity[];
  timeline: TimelineEntry[];
}

export async function exportAll(d: CampaignDB = db): Promise<ExportFile> {
  const [settings, types, entities, timeline] = await Promise.all([
    d.settings.get('main'),
    d.types.toArray(),
    d.entities.toArray(),
    d.timeline.toArray(),
  ]);
  return {
    format: 'ttrpg-campaign-tracker',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: settings!,
    types,
    entities,
    timeline,
  };
}

export function validateExport(data: unknown): ExportFile {
  const f = data as Partial<ExportFile>;
  if (!f || f.format !== 'ttrpg-campaign-tracker') throw new Error('This is not a Campaign Tracker export file.');
  if (f.version !== 1) throw new Error(`Unsupported export version: ${String(f.version)}`);
  if (!f.settings || !Array.isArray(f.types) || !Array.isArray(f.entities) || !Array.isArray(f.timeline)) {
    throw new Error('Export file is missing required sections.');
  }
  return f as ExportFile;
}

/** Replaces everything in the database with the file's contents. */
export async function importAll(data: unknown, d: CampaignDB = db): Promise<void> {
  const f = validateExport(data);
  await d.transaction('rw', [d.types, d.entities, d.timeline, d.settings], async () => {
    await Promise.all([d.types.clear(), d.entities.clear(), d.timeline.clear(), d.settings.clear()]);
    await d.settings.put({ ...f.settings, id: 'main' });
    await d.types.bulkPut(f.types);
    await d.entities.bulkPut(f.entities);
    await d.timeline.bulkPut(f.timeline);
  });
}
