import { useMemo, useState } from 'react';
import { DatePicker, EntityLink, Picker, StateView, TypeTag, ValueView } from '../components/common';
import { compareDates } from '../lib/calendar';
import { db } from '../lib/db';
import { derive, sortTimeline, valueBefore } from '../lib/derive';
import { detectReferences } from '../lib/references';
import { newId, type Change, type FieldState, type TimelineEntry, type Value } from '../lib/types';
import { href, navigate } from '../router';
import { useCampaign } from '../store';

function single(s: FieldState): Value | null {
  return Array.isArray(s) ? (s[0] ?? null) : s;
}

function ChangeRow({
  draft,
  index,
  conflict,
  onUpdate,
  onRemove,
}: {
  draft: TimelineEntry;
  index: number;
  conflict?: string;
  onUpdate: (ch: Change) => void;
  onRemove: () => void;
}) {
  const c = useCampaign();
  const change = draft.changes[index];
  const entity = change.entityId ? c.entityById.get(change.entityId) : undefined;
  const type = entity ? c.typeById.get(entity.typeId) : undefined;
  const field = type?.fields.find((f) => f.id === change.fieldId);

  // The field's value just before this change, given everything earlier in the timeline
  // and earlier changes in this same entry.
  const before = useMemo<FieldState>(
    () =>
      entity && field
        ? valueBefore(c.settings.calendar, c.types, c.entities, c.timeline, draft, index, entity.id, field.id)
        : null,
    [c, draft, index, entity, field],
  );

  if (!change.entityId) {
    return (
      <div className="change-row">
        <Picker placeholder="Search for an entry…" autoFocus onPick={(v) => v.t === 'ref' && onUpdate({ ...change, entityId: v.id })} />
        <button className="btn small" onClick={onRemove}>
          Cancel
        </button>
      </div>
    );
  }

  const trackedFields = type?.fields.filter((f) => f.tracked) ?? [];
  const currentList: Value[] = !before ? [] : Array.isArray(before) ? before : [before];

  return (
    <div className={'change-row' + (conflict ? ' has-conflict' : '')}>
      <div className="change-parts">
        <span className="chip">
          <EntityLink id={change.entityId} />
        </span>
        {entity && <TypeTag typeId={entity.typeId} />}
        <span className="sep">–</span>
        <select
          aria-label="Field"
          value={change.fieldId}
          autoFocus={!change.fieldId}
          onChange={(e) => {
            const f = trackedFields.find((x) => x.id === e.target.value);
            if (!f || !entity) return onUpdate({ ...change, fieldId: '' });
            const b = valueBefore(c.settings.calendar, c.types, c.entities, c.timeline, draft, index, entity.id, f.id);
            onUpdate({ ...change, fieldId: f.id, op: f.multi ? 'add' : 'set', from: f.multi ? null : single(b), to: null });
          }}
        >
          <option value="">Choose field…</option>
          {trackedFields.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        {!entity && <span className="error small">This entry was deleted.</span>}
        {entity && trackedFields.length === 0 && <span className="muted small">This type has no tracked fields (add some in Setup).</span>}

        {field && !field.multi && (
          <>
            <span className="sep">–</span>
            <span className="from">
              <ValueView value={change.from} />
            </span>
            <span className="muted">changed to</span>
            {change.to ? (
              <span className="chip">
                <ValueView value={change.to} />
                <button className="chip-x" onClick={() => onUpdate({ ...change, to: null })} aria-label="Clear">
                  ×
                </button>
              </span>
            ) : (
              <Picker
                placeholder={field.kind === 'ref' ? 'Search…' : 'Choose or write…'}
                autoFocus
                typeId={field.kind === 'ref' ? field.refTypeId : undefined}
                allowEntities={field.kind === 'ref'}
                choices={field.kind === 'choice' ? field.options : undefined}
                allowWriteIn
                exclude={new Set([entity!.id])}
                onPick={(v) => onUpdate({ ...change, to: v })}
              />
            )}
          </>
        )}

        {field && field.multi && (
          <>
            <select
              aria-label="Operation"
              value={change.op}
              onChange={(e) => onUpdate({ ...change, op: e.target.value as Change['op'], to: null })}
            >
              <option value="add">joins / gains</option>
              <option value="remove">leaves / loses</option>
            </select>
            {change.to ? (
              <span className="chip">
                <ValueView value={change.to} />
                <button className="chip-x" onClick={() => onUpdate({ ...change, to: null })} aria-label="Clear">
                  ×
                </button>
              </span>
            ) : change.op === 'remove' ? (
              currentList.length ? (
                <span className="choices">
                  {currentList.map((v, i) => (
                    <button key={i} className="btn small" onClick={() => onUpdate({ ...change, to: v })}>
                      <ValueView value={v} />
                    </button>
                  ))}
                </span>
              ) : (
                <span className="muted small">Nothing to remove at this point.</span>
              )
            ) : (
              <Picker
                placeholder="Search…"
                autoFocus
                typeId={field.kind === 'ref' ? field.refTypeId : undefined}
                allowEntities={field.kind === 'ref'}
                choices={field.kind === 'choice' ? field.options : undefined}
                allowWriteIn
                exclude={new Set([entity!.id, ...currentList.flatMap((v) => (v.t === 'ref' ? [v.id] : []))])}
                onPick={(v) => onUpdate({ ...change, to: v })}
              />
            )}
            <span className="muted small">
              (now: <StateView state={before} />)
            </span>
          </>
        )}
      </div>
      <button className="btn small ghost" onClick={onRemove} aria-label="Remove change">
        ✕
      </button>
      {conflict && (
        <div className="conflict-msg">
          ⚠ {conflict}
          {field && !field.multi && change.op === 'set' && (
            <button className="btn small" onClick={() => onUpdate({ ...change, from: single(before) })}>
              Re-sync “from” to <StateView state={before} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function TimelineEditor({ id }: { id?: string }) {
  const c = useCampaign();
  const cal = c.settings.calendar;
  const existing = id ? c.timelineById.get(id) : undefined;
  const [draft, setDraft] = useState<TimelineEntry>(() => {
    if (existing) return structuredClone(existing);
    const sorted = sortTimeline(cal, c.timeline);
    const last = sorted[sorted.length - 1];
    const date = last ? { ...last.date } : { year: 1492, month: 0, day: 1 };
    const sessions = c.timeline.filter((t) => t.kind === 'session').length;
    return {
      id: newId(),
      kind: 'session',
      sessionName: `Session ${sessions + 1}`,
      date,
      order: nextOrder(c.timeline, date, cal),
      summary: '',
      changes: [],
      refs: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  });
  const [error, setError] = useState('');

  const liveConflicts = useMemo(() => {
    const others = c.timeline.filter((t) => t.id !== draft.id);
    return derive(cal, c.types, c.entities, [...others, draft]).conflicts;
  }, [c, cal, draft]);

  if (id && !existing) return <div className="page"><p>That timeline entry doesn’t exist.</p></div>;

  const updateChange = (i: number, ch: Change) =>
    setDraft((d) => ({ ...d, changes: d.changes.map((x, j) => (j === i ? ch : x)) }));
  const removeChange = (i: number) => setDraft((d) => ({ ...d, changes: d.changes.filter((_, j) => j !== i) }));
  const addChange = () =>
    setDraft((d) => ({
      ...d,
      changes: [...d.changes, { id: newId(), entityId: '', fieldId: '', op: 'set', from: null, to: null }],
    }));

  const save = async () => {
    if (!draft.summary.trim()) return setError('A summary is required.');
    const complete = draft.changes.filter((ch) => ch.entityId && ch.fieldId && ch.to);
    const dropped = draft.changes.length - complete.length;
    if (dropped && !confirm(`${dropped} unfinished change${dropped === 1 ? '' : 's'} will be discarded. Save anyway?`)) return;
    // References recomputed only when the summary text itself was edited.
    const summaryChanged = !existing || existing.summary !== draft.summary;
    const refs = summaryChanged ? detectReferences(draft.summary, c.entities) : draft.refs;
    await db.timeline.put({ ...draft, changes: complete, refs, updatedAt: Date.now() });
    navigate(`/timeline/${draft.id}`);
  };

  const remove = async () => {
    if (!existing || !confirm('Delete this timeline entry and all its changes?')) return;
    await db.timeline.delete(existing.id);
    navigate('/timeline');
  };

  return (
    <div className="page editor">
      <div className="page-head">
        <h1>{existing ? 'Edit timeline entry' : 'New timeline entry'}</h1>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="form-grid">
        <label>
          Kind
          <select
            value={draft.kind}
            onChange={(e) => {
              const kind = e.target.value as TimelineEntry['kind'];
              const auto = /^Session \d+$/.test(draft.sessionName);
              const sessions = c.timeline.filter((t) => t.kind === 'session' && t.id !== draft.id).length;
              const sessionName = kind === 'event' && auto ? '' : kind === 'session' && !draft.sessionName ? `Session ${sessions + 1}` : draft.sessionName;
              setDraft({ ...draft, kind, sessionName });
            }}
          >
            <option value="session">Session</option>
            <option value="event">Event (between sessions / backstory)</option>
          </select>
        </label>
        <label>
          {draft.kind === 'session' ? 'Session name' : 'Title (optional)'}
          <input value={draft.sessionName} onChange={(e) => setDraft({ ...draft, sessionName: e.target.value })} />
        </label>
        <label>
          In-world date *
          <DatePicker
            value={draft.date}
            onChange={(date) =>
              setDraft((d) => ({
                ...d,
                date,
                order: compareDates(cal, d.date, date) === 0 ? d.order : nextOrder(c.timeline.filter((t) => t.id !== d.id), date, cal),
              }))
            }
          />
        </label>
        <label>
          Order within the day <span className="muted small">(lower first)</span>
          <input type="number" value={draft.order} onChange={(e) => setDraft({ ...draft, order: Number(e.target.value) || 0 })} />
        </label>
      </div>

      <label className="block">
        Summary *
        <textarea
          rows={12}
          value={draft.summary}
          onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
          placeholder="What happened. Names of entries typed here are linked when you save."
        />
      </label>

      <fieldset>
        <legend>Changes</legend>
        {draft.changes.length === 0 && <p className="muted small">No changes yet.</p>}
        {draft.changes.map((ch, i) => (
          <ChangeRow
            key={ch.id}
            draft={draft}
            index={i}
            conflict={liveConflicts.get(ch.id)}
            onUpdate={(x) => updateChange(i, x)}
            onRemove={() => removeChange(i)}
          />
        ))}
        <button className="btn" onClick={addChange}>
          + Add change
        </button>
      </fieldset>

      <div className="actions">
        <button className="btn primary" onClick={save}>
          Save
        </button>
        <a className="btn" href={existing ? href.entry(existing.id) : href.timeline()}>
          Cancel
        </a>
        {existing && (
          <button className="btn danger right" onClick={remove}>
            Delete
          </button>
        )}
      </div>
    </div>
  );
}

function nextOrder(timeline: TimelineEntry[], date: TimelineEntry['date'], cal: Parameters<typeof compareDates>[0]): number {
  const same = timeline.filter((t) => compareDates(cal, t.date, date) === 0);
  return same.length ? Math.max(...same.map((t) => t.order)) + 1 : 0;
}
