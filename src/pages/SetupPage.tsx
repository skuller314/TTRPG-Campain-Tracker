import { useEffect, useRef, useState } from 'react';
import { db, exportBackup, importBackup } from '../lib/db';
import { newId, type CalendarConfig, type EntityType, type FieldDef } from '../lib/types';
import { useCampaign } from '../store';

function CalendarEditor() {
  const c = useCampaign();
  const [cal, setCal] = useState<CalendarConfig>(() => structuredClone(c.settings.calendar));
  const [weekdays, setWeekdays] = useState(cal.weekdays.join(', '));
  const [saved, setSaved] = useState(false);
  const dirty = JSON.stringify({ ...cal, weekdays: split(weekdays) }) !== JSON.stringify(c.settings.calendar);

  const setMonth = (i: number, patch: Partial<CalendarConfig['months'][number]>) =>
    setCal({ ...cal, months: cal.months.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= cal.months.length) return;
    const months = [...cal.months];
    [months[i], months[j]] = [months[j], months[i]];
    setCal({ ...cal, months });
  };
  const save = async () => {
    if (!cal.months.length) return alert('The calendar needs at least one month.');
    await db.settings.put({ ...c.settings, calendar: { ...cal, weekdays: split(weekdays) } });
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  const yearLen = cal.months.reduce((s, m) => s + Math.max(1, m.days), 0);
  return (
    <section className="card">
      <h2>Calendar</h2>
      <p className="muted small">
        Dates are stored as year / month position / day, so renaming months is safe. Removing or reordering months
        changes what existing dates mean. Year length: {yearLen} days.
      </p>
      <table className="list compact">
        <thead>
          <tr>
            <th>Month</th>
            <th>Days</th>
            <th title="A festival or holiday outside the normal week cycle">Festival day(s)</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {cal.months.map((m, i) => (
            <tr key={i}>
              <td>
                <input value={m.name} onChange={(e) => setMonth(i, { name: e.target.value })} />
              </td>
              <td>
                <input type="number" min={1} className="num" value={m.days} onChange={(e) => setMonth(i, { days: Math.max(1, Number(e.target.value) || 1) })} />
              </td>
              <td>
                <input type="checkbox" checked={!!m.intercalary} onChange={(e) => setMonth(i, { intercalary: e.target.checked })} />
              </td>
              <td className="nowrap">
                <button className="btn small ghost" onClick={() => move(i, -1)} aria-label="Move up">↑</button>
                <button className="btn small ghost" onClick={() => move(i, 1)} aria-label="Move down">↓</button>
                <button className="btn small ghost" onClick={() => setCal({ ...cal, months: cal.months.filter((_, j) => j !== i) })} aria-label="Remove">✕</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn small" onClick={() => setCal({ ...cal, months: [...cal.months, { name: 'New month', days: 30 }] })}>
        + Month
      </button>
      <div className="form-grid">
        <label>
          Weekday names <span className="muted small">(comma separated)</span>
          <input value={weekdays} onChange={(e) => setWeekdays(e.target.value)} />
        </label>
        <label>
          Era label
          <input value={cal.eraLabel} onChange={(e) => setCal({ ...cal, eraLabel: e.target.value })} />
        </label>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={!dirty} onClick={save}>
          Save calendar
        </button>
        {saved && <span className="muted">Saved.</span>}
      </div>
    </section>
  );
}

function split(s: string): string[] {
  return s.split(',').map((x) => x.trim()).filter(Boolean);
}

function FieldRow({
  field,
  types,
  onChange,
  onRemove,
}: {
  field: FieldDef;
  types: EntityType[];
  onChange: (f: FieldDef) => void;
  onRemove: () => void;
}) {
  const [opts, setOpts] = useState((field.options ?? []).join(', '));
  return (
    <tr>
      <td>
        <input value={field.name} onChange={(e) => onChange({ ...field, name: e.target.value })} />
      </td>
      <td>
        <select value={field.kind} onChange={(e) => onChange({ ...field, kind: e.target.value as FieldDef['kind'] })}>
          <option value="text">Text</option>
          <option value="choice">Choice list</option>
          <option value="ref">Link to entry</option>
        </select>
      </td>
      <td>
        {field.kind === 'choice' && (
          <input
            placeholder="Options, comma separated"
            value={opts}
            onChange={(e) => {
              setOpts(e.target.value);
              onChange({ ...field, options: split(e.target.value) });
            }}
          />
        )}
        {field.kind === 'ref' && (
          <div className="type-checks" title="Which kinds of entries this can point to (none ticked = any)">
            {types.map((t) => (
              <label key={t.id} className="inline small">
                <input
                  type="checkbox"
                  checked={field.refTypeIds?.includes(t.id) ?? false}
                  onChange={(e) => {
                    const cur = new Set(field.refTypeIds ?? []);
                    if (e.target.checked) cur.add(t.id);
                    else cur.delete(t.id);
                    onChange({ ...field, refTypeIds: [...cur] });
                  }}
                />
                {t.name}
              </label>
            ))}
          </div>
        )}
      </td>
      <td title="Changes over time via timeline entries">
        <input type="checkbox" checked={field.tracked} onChange={(e) => onChange({ ...field, tracked: e.target.checked })} />
      </td>
      <td title="Can hold several values (e.g. multiple factions)">
        <input type="checkbox" checked={field.multi} onChange={(e) => onChange({ ...field, multi: e.target.checked })} />
      </td>
      <td title="This entry's location. It may point to a place, or to a group/character it travels with.">
        <input
          type="checkbox"
          disabled={field.kind !== 'ref'}
          checked={!!field.isLocation}
          onChange={(e) => onChange({ ...field, isLocation: e.target.checked })}
        />
      </td>
      <td>
        <button className="btn small ghost" onClick={onRemove} aria-label="Remove field">
          ✕
        </button>
      </td>
    </tr>
  );
}

function TypeEditor({ type }: { type: EntityType }) {
  const c = useCampaign();
  const [t, setT] = useState<EntityType>(() => structuredClone(type));
  const [saved, setSaved] = useState(false);
  const dirty = JSON.stringify(t) !== JSON.stringify(type);
  const count = c.entities.filter((e) => e.typeId === type.id).length;

  const save = async () => {
    if (!t.name.trim()) return alert('Type needs a name.');
    await db.types.put({ ...t, plural: t.plural.trim() || t.name.trim() + 's' });
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };
  const remove = async () => {
    if (count) return alert(`There are ${count} entries of this type. Delete or retype them first.`);
    if (confirm(`Delete the type “${type.name}”?`)) await db.types.delete(type.id);
  };
  const removeField = (i: number) => {
    const f = t.fields[i];
    const used = c.timeline.some((x) => x.changes.some((ch) => ch.fieldId === f.id));
    if (used && !confirm(`Timeline changes use “${f.name}”. They will be flagged as conflicts. Remove anyway?`)) return;
    setT({ ...t, fields: t.fields.filter((_, j) => j !== i) });
  };

  return (
    <details className="card type-editor">
      <summary>
        <strong>{type.name}</strong> <span className="muted small">{count} entries · {type.fields.length} fields</span>
      </summary>
      <div className="form-grid">
        <label>
          Name
          <input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} />
        </label>
        <label>
          Plural
          <input value={t.plural} onChange={(e) => setT({ ...t, plural: e.target.value })} />
        </label>
        <label className="inline">
          <input type="checkbox" checked={t.hierarchical} onChange={(e) => setT({ ...t, hierarchical: e.target.checked })} /> Can be
          nested inside each other (like locations)
        </label>
      </div>
      <table className="list compact">
        <thead>
          <tr>
            <th>Field</th>
            <th>Kind</th>
            <th>Options / target</th>
            <th>Tracked</th>
            <th>Multiple</th>
            <th>Is location</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {t.fields.map((f, i) => (
            <FieldRow
              key={f.id}
              field={f}
              types={c.types}
              onChange={(nf) => setT({ ...t, fields: t.fields.map((x, j) => (j === i ? nf : x)) })}
              onRemove={() => removeField(i)}
            />
          ))}
        </tbody>
      </table>
      <button
        className="btn small"
        onClick={() => setT({ ...t, fields: [...t.fields, { id: newId(), name: 'New field', kind: 'text', tracked: false, multi: false }] })}
      >
        + Field
      </button>
      <div className="actions">
        <button className="btn primary" disabled={!dirty} onClick={save}>
          Save type
        </button>
        {dirty && <button className="btn" onClick={() => setT(structuredClone(type))}>Revert</button>}
        {saved && <span className="muted">Saved.</span>}
        <button className="btn danger right" onClick={remove}>
          Delete type
        </button>
      </div>
    </details>
  );
}

function DataSection() {
  const c = useCampaign();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');
  const [persisted, setPersisted] = useState(false);
  useEffect(() => void navigator.storage?.persisted?.().then(setPersisted), []);

  const doExport = async () => {
    const bytes = await exportBackup();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }));
    const safe = c.settings.campaignName.replace(/[^\w-]+/g, '_') || 'campaign';
    a.download = `${safe}-${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const doImport = async (file: File) => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!confirm('Importing REPLACES everything currently in the tracker. Export a backup first if unsure. Continue?')) return;
      await importBackup(bytes);
      setMsg(`Imported ${file.name}.`);
    } catch (e) {
      setMsg(`Import failed: ${(e as Error).message}`);
    }
  };

  return (
    <section className="card">
      <h2>Data</h2>
      <p className="muted small">
        Everything is stored in this browser on this device. Export regularly as a backup: a .zip with your campaign
        and the original map images. Clearing browser data for this site would erase it.
      </p>
      <p className="muted small">
        Storage:{' '}
        {persisted
          ? 'kept permanently (the browser won’t clear it to free space).'
          : 'the browser may clear it if the disk runs low on space. The app asks to keep it when you add a map.'}
      </p>
      <div className="actions">
        <button className="btn primary" onClick={doExport}>
          Export backup (.zip)
        </button>
        <button className="btn" onClick={() => fileRef.current?.click()}>
          Import backup…
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".zip,.json,application/zip,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) doImport(f);
            e.target.value = '';
          }}
        />
        {msg && <span className="muted">{msg}</span>}
      </div>
    </section>
  );
}

export function SetupPage() {
  const c = useCampaign();
  const [name, setName] = useState(c.settings.campaignName);
  return (
    <div className="page">
      <div className="page-head">
        <h1>Setup</h1>
      </div>
      <section className="card">
        <label>
          Campaign name
          <span className="row">
            <input value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn" disabled={name === c.settings.campaignName} onClick={() => db.settings.put({ ...c.settings, campaignName: name })}>
              Save
            </button>
          </span>
        </label>
      </section>
      <CalendarEditor />
      <section>
        <h2>Entry types and fields</h2>
        <p className="muted small">
          <strong>Tracked</strong> fields change only through timeline entries. Untracked fields are plain details
          edited on the wiki page.
        </p>
        {c.types.map((t) => (
          <TypeEditor key={t.id} type={t} />
        ))}
        <button
          className="btn"
          onClick={() =>
            db.types.put({
              id: newId(),
              name: 'New type',
              plural: 'New types',
              hierarchical: false,
              fields: [],
              order: Math.max(0, ...c.types.map((t) => t.order)) + 1,
            })
          }
        >
          + New type
        </button>
      </section>
      <DataSection />
    </div>
  );
}
