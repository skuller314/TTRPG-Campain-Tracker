import Dexie, { type EntityTable } from 'dexie';
import { DEFAULT_CALENDAR } from './calendar';
import { defaultTypes } from './defaults';
import { migrate, SCHEMA_VERSION, type OldTimelineEntry } from './migrate';
import type { Draft, Entity, EntityType, Settings, Thread, TimelineEntry } from './types';

class CampaignDB extends Dexie {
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
    this.version(4).stores({ timeline: 'id' }); // entries no longer have an entry-wide refs list
  }
}

export const db = new CampaignDB();

/** Seeds a fresh database and upgrades an existing one to the current data layout. */
export async function ensureSeeded(d: CampaignDB = db): Promise<void> {
  await d.transaction('rw', [d.types, d.settings, d.entities, d.timeline, d.drafts], async () => {
    const settings = await d.settings.get('main');
    if (!settings) {
      await d.settings.put({ id: 'main', campaignName: 'My Campaign', calendar: DEFAULT_CALENDAR, schemaVersion: SCHEMA_VERSION });
      if ((await d.types.count()) === 0) await d.types.bulkPut(defaultTypes());
      return;
    }
    const from = settings.schemaVersion ?? 1;
    if (from < SCHEMA_VERSION) {
      const [types, entities, timeline, drafts] = await Promise.all([
        d.types.toArray(),
        d.entities.toArray(),
        d.timeline.toArray() as Promise<OldTimelineEntry[]>,
        d.drafts.toArray(),
      ]);
      const up = migrate({ types, entities, timeline, drafts }, from);
      await Promise.all([d.types.clear(), d.timeline.clear(), d.drafts.clear()]);
      await d.types.bulkPut(up.types);
      await d.timeline.bulkPut(up.timeline);
      await d.drafts.bulkPut(up.drafts);
      await d.settings.put({ ...settings, schemaVersion: SCHEMA_VERSION });
    }
  });
}

const EXPORT_VERSION = 4;

interface ExportFile {
  format: 'ttrpg-campaign-tracker';
  /** 1–4; older files are upgraded on import (see settings.schemaVersion) */
  version: number;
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
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    settings: settings!,
    types,
    entities,
    timeline,
    drafts,
    threads,
  };
}

function validateExport(data: unknown): ExportFile {
  const f = data as Partial<ExportFile>;
  if (!f || f.format !== 'ttrpg-campaign-tracker') throw new Error('This is not a Campaign Tracker export file.');
  if (!Number.isInteger(f.version) || f.version! < 1 || f.version! > EXPORT_VERSION) throw new Error(`Unsupported export version: ${String(f.version)}`);
  if (!f.settings || !Array.isArray(f.types) || !Array.isArray(f.entities) || !Array.isArray(f.timeline)) {
    throw new Error('Export file is missing required sections.');
  }
  return f as ExportFile;
}

/** Replaces everything in the database with the file's contents (upgrading old files). */
export async function importAll(data: unknown, d: CampaignDB = db): Promise<void> {
  const f = validateExport(data);
  const from = f.settings.schemaVersion ?? 1;
  const up = migrate({ types: f.types, entities: f.entities, timeline: f.timeline, drafts: f.drafts ?? [] }, from);
  await d.transaction('rw', [d.types, d.entities, d.timeline, d.settings, d.drafts, d.threads], async () => {
    await Promise.all([d.types.clear(), d.entities.clear(), d.timeline.clear(), d.settings.clear(), d.drafts.clear(), d.threads.clear()]);
    await d.settings.put({ ...f.settings, id: 'main', schemaVersion: SCHEMA_VERSION });
    await d.types.bulkPut(up.types);
    await d.entities.bulkPut(f.entities);
    await d.timeline.bulkPut(up.timeline);
    await d.drafts.bulkPut(up.drafts);
    if (f.threads?.length) await d.threads.bulkPut(f.threads);
  });
}
