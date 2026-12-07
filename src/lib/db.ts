import Dexie, { type EntityTable } from 'dexie';
import { DEFAULT_CALENDAR } from './calendar';
import { defaultTypes } from './defaults';
import { migrateTypes, SCHEMA_VERSION } from './migrate';
import type { Draft, Entity, EntityType, Settings, Thread, TimelineEntry } from './types';

export class CampaignDB extends Dexie {
  types!: EntityTable<EntityType, 'id'>;
  entities!: EntityTable<Entity, 'id'>;
  timeline!: EntityTable<TimelineEntry, 'id'>;
  settings!: EntityTable<Settings, 'id'>;
  drafts!: EntityTable<Draft, 'id'>;
  threads!: EntityTable<Thread, 'id'>;

  constructor(name = 'campaign-tracker') {
    super(name);
    this.version(1).stores({
      types: 'id, order',
      entities: 'id, typeId, name, *refs',
      timeline: 'id, *refs',
      settings: 'id',
    });
    this.version(2).stores({ drafts: 'id, kind, updatedAt' });
    this.version(3).stores({ threads: 'id, title' });
  }
}

export const db = new CampaignDB();

/** Seeds a fresh database and upgrades an existing one to the current data layout. */
export async function ensureSeeded(d: CampaignDB = db): Promise<void> {
  await d.transaction('rw', [d.types, d.settings, d.entities, d.timeline], async () => {
    const settings = await d.settings.get('main');
    if (!settings) {
      await d.settings.put({ id: 'main', campaignName: 'My Campaign', calendar: DEFAULT_CALENDAR, schemaVersion: SCHEMA_VERSION });
      if ((await d.types.count()) === 0) await d.types.bulkPut(defaultTypes());
      return;
    }
    const from = settings.schemaVersion ?? 1;
    if (from < SCHEMA_VERSION) {
      const [types, entities, timeline] = await Promise.all([d.types.toArray(), d.entities.toArray(), d.timeline.toArray()]);
      await d.types.clear();
      await d.types.bulkPut(migrateTypes(types, entities, timeline, from));
      await d.settings.put({ ...settings, schemaVersion: SCHEMA_VERSION });
    }
  });
}

export interface ExportFile {
  format: 'ttrpg-campaign-tracker';
  version: 1 | 2 | 3;
  exportedAt: string;
  settings: Settings;
  types: EntityType[];
  entities: Entity[];
  timeline: TimelineEntry[];
  drafts?: Draft[];
  threads?: Thread[];
}

export async function exportAll(d: CampaignDB = db): Promise<ExportFile> {
  const [settings, types, entities, timeline, drafts, threads] = await Promise.all([
    d.settings.get('main'),
    d.types.toArray(),
    d.entities.toArray(),
    d.timeline.toArray(),
    d.drafts.toArray(),
    d.threads.toArray(),
  ]);
  return {
    format: 'ttrpg-campaign-tracker',
    version: 3,
    exportedAt: new Date().toISOString(),
    settings: settings!,
    types,
    entities,
    timeline,
    drafts,
    threads,
  };
}

export function validateExport(data: unknown): ExportFile {
  const f = data as Partial<ExportFile>;
  if (!f || f.format !== 'ttrpg-campaign-tracker') throw new Error('This is not a Campaign Tracker export file.');
  if (f.version !== 1 && f.version !== 2 && f.version !== 3) throw new Error(`Unsupported export version: ${String(f.version)}`);
  if (!f.settings || !Array.isArray(f.types) || !Array.isArray(f.entities) || !Array.isArray(f.timeline)) {
    throw new Error('Export file is missing required sections.');
  }
  return f as ExportFile;
}

/** Replaces everything in the database with the file's contents (upgrading old files). */
export async function importAll(data: unknown, d: CampaignDB = db): Promise<void> {
  const f = validateExport(data);
  const from = f.settings.schemaVersion ?? 1;
  const types = migrateTypes(f.types, f.entities, f.timeline, from);
  await d.transaction('rw', [d.types, d.entities, d.timeline, d.settings, d.drafts, d.threads], async () => {
    await Promise.all([d.types.clear(), d.entities.clear(), d.timeline.clear(), d.settings.clear(), d.drafts.clear(), d.threads.clear()]);
    await d.settings.put({ ...f.settings, id: 'main', schemaVersion: SCHEMA_VERSION });
    await d.types.bulkPut(types);
    await d.entities.bulkPut(f.entities);
    await d.timeline.bulkPut(f.timeline);
    if (f.drafts?.length) await d.drafts.bulkPut(f.drafts);
    if (f.threads?.length) await d.threads.bulkPut(f.threads);
  });
}
