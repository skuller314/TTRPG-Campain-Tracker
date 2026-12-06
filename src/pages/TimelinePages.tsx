import { useState } from 'react';
import { ConflictBadge, DateText, EntityLink, EntryTitle, TypeTag, entryLabel } from '../components/common';
import { href } from '../router';
import { useCampaign } from '../store';
import { ChangeText } from './EntityPage';

export function TimelinePage() {
  const c = useCampaign();
  const [kind, setKind] = useState<'all' | 'session' | 'event'>('all');
  const [filter, setFilter] = useState('');
  const q = filter.trim().toLowerCase();
  const list = c.derived.sorted.filter(
    (t) =>
      (kind === 'all' || t.kind === kind) &&
      (!q || t.summary.toLowerCase().includes(q) || t.sessionName.toLowerCase().includes(q)),
  );
  const totalConflicts = [...c.derived.conflictCount.values()].reduce((a, b) => a + b, 0);

  return (
    <div className="page">
      <div className="page-head">
        <h1>Timeline</h1>
        <ConflictBadge count={totalConflicts} title="Changes that no longer agree with earlier entries" />
        <a className="btn primary" href={href.newEntry()}>
          + New entry
        </a>
      </div>
      <div className="toolbar">
        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="all">Sessions and events</option>
          <option value="session">Sessions only</option>
          <option value="event">Events only</option>
        </select>
        <input className="filter" placeholder="Filter summaries…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      {list.length === 0 ? (
        <p className="muted">{c.timeline.length ? 'Nothing matches.' : 'No timeline entries yet.'}</p>
      ) : (
        <ol className="timeline">
          {list.map((t) => (
            <li key={t.id} className={`tl-item tl-${t.kind}`}>
              <div className="tl-date">
                <DateText date={t.date} />
              </div>
              <div className="tl-body">
                <div className="row">
                  <EntryTitle entry={t} />
                  <ConflictBadge count={c.derived.conflictCount.get(t.id) ?? 0} />
                  {t.changes.length > 0 && <span className="muted small">{t.changes.length} change{t.changes.length === 1 ? '' : 's'}</span>}
                </div>
                <p className="excerpt">{t.summary.length > 220 ? t.summary.slice(0, 220) + '…' : t.summary}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function TimelineEntryPage({ id }: { id: string }) {
  const c = useCampaign();
  const entry = c.timelineById.get(id);
  if (!entry) return <div className="page"><p>That timeline entry doesn’t exist.</p></div>;
  const idx = c.derived.sorted.findIndex((t) => t.id === id);
  const prev = c.derived.sorted[idx - 1];
  const next = c.derived.sorted[idx + 1];

  return (
    <div className="page">
      <div className="pager">
        {prev ? <a href={href.entry(prev.id)}>← {entryLabel(prev)}</a> : <span />}
        <a href={href.timeline()}>Timeline</a>
        {next ? <a href={href.entry(next.id)}>{entryLabel(next)} →</a> : <span />}
      </div>
      <div className="page-head">
        <h1>{entryLabel(entry)}</h1>
        <span className={`kind kind-${entry.kind}`}>{entry.kind === 'session' ? 'Session' : 'Event'}</span>
        <ConflictBadge count={c.derived.conflictCount.get(entry.id) ?? 0} />
        <a className="btn" href={href.editEntry(entry.id)}>
          Edit
        </a>
      </div>
      <p className="muted">
        <DateText date={entry.date} />
      </p>
      <div className="prose">{entry.summary}</div>

      {entry.changes.length > 0 && (
        <section>
          <h2>Changes</h2>
          <ul className="changes">
            {entry.changes.map((ch) => {
              const ent = c.entityById.get(ch.entityId);
              const field = ent ? c.field(ent.typeId, ch.fieldId) : undefined;
              const conflict = c.derived.conflicts.get(ch.id);
              return (
                <li key={ch.id} className={conflict ? 'has-conflict' : ''}>
                  <EntityLink id={ch.entityId} /> – {field?.name ?? '(missing field)'} – <ChangeText item={{ change: ch, before: null }} />
                  {conflict && (
                    <div className="conflict-msg">
                      ⚠ {conflict} <a href={href.editEntry(entry.id)}>Fix in editor</a>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="refs">
        <h2>References</h2>
        {entry.refs.length ? (
          <ul className="ref-list">
            {entry.refs.map((r) => (
              <li key={r}>
                <EntityLink id={r} /> {c.entityById.get(r) && <TypeTag typeId={c.entityById.get(r)!.typeId} />}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">No entries are named in this summary.</p>
        )}
      </section>
    </div>
  );
}

export function HomePage() {
  const c = useCampaign();
  const recent = [...c.derived.sorted].reverse().slice(0, 6);
  const edited = [...c.entities].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 10);
  const conflicted = c.derived.sorted.filter((t) => c.derived.conflictCount.get(t.id));
  const latest = c.derived.sorted[c.derived.sorted.length - 1];
  return (
    <div className="page">
      <div className="page-head">
        <h1>{c.settings.campaignName}</h1>
      </div>
      <p className="muted">
        {latest ? (
          <>
            Latest in-world date: <DateText date={latest.date} />
          </>
        ) : (
          'No timeline entries yet.'
        )}{' '}
        · Press <kbd>Ctrl</kbd>+<kbd>K</kbd> or <kbd>/</kbd> to search.
      </p>
      {conflicted.length > 0 && (
        <section className="card notice">
          <h3>⚠ Entries with conflicts</h3>
          <ul className="plain">
            {conflicted.map((t) => (
              <li key={t.id}>
                <EntryTitle entry={t} /> <ConflictBadge count={c.derived.conflictCount.get(t.id)!} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="two-col">
        <section className="card">
          <h3>Recent timeline</h3>
          {recent.length ? (
            <ul className="plain">
              {recent.map((t) => (
                <li key={t.id}>
                  <span className="muted small">
                    <DateText date={t.date} />
                  </span>{' '}
                  <EntryTitle entry={t} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">
              <a href={href.newEntry()}>Add your first session or event</a>
            </p>
          )}
        </section>
        <section className="card">
          <h3>Recently edited</h3>
          {edited.length ? (
            <ul className="plain">
              {edited.map((e) => (
                <li key={e.id}>
                  <EntityLink entity={e} /> <TypeTag typeId={e.typeId} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">No entries yet. Pick a type in the sidebar to start your wiki.</p>
          )}
        </section>
      </div>
    </div>
  );
}
