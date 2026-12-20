import { useState } from 'react';
import { BeatThreadChips, ChangeText, ConflictBadge, DateText, DraftBanner, EntityLink, EntryTitle, KnownMark, TypeTag, entryLabel } from '../components/common';
import { sortTimeline } from '../lib/derive';
import { entryRefs, entryText } from '../lib/types';
import { href } from '../router';
import { useCampaign } from '../store';
import { ThreadEventText } from './ThreadPages';

function excerpt(text: string): string {
  return text.length > 220 ? text.slice(0, 220) + '…' : text;
}

export function TimelinePage() {
  const c = useCampaign();
  const [kind, setKind] = useState<'all' | 'session' | 'event'>('all');
  const [filter, setFilter] = useState('');
  const q = filter.trim().toLowerCase();
  // All committed entries; when viewing "as of" a date, later ones are shown dimmed.
  const all = sortTimeline(c.settings.calendar, c.timeline);
  const list = all.filter(
    (t) =>
      (kind === 'all' || t.kind === kind) &&
      (!q || entryText(t).toLowerCase().includes(q) || t.sessionName.toLowerCase().includes(q)),
  );
  const totalConflicts = [...c.derived.conflictCount.values()].reduce((a, b) => a + b, 0);

  return (
    <div className="page">
      <div className="page-head">
        <h1>Timeline</h1>
        <ConflictBadge count={totalConflicts} title="Changes that no longer agree with earlier entries" />
        {!c.readOnly && (
          <a className="btn primary" href={href.newEntry()}>
            + New entry
          </a>
        )}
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
            <li key={t.id} className={`tl-item tl-${t.kind}` + (c.derived.included.has(t.id) ? '' : ' future')}>
              <div className="tl-date">
                <DateText date={t.date} />
              </div>
              <div className="tl-body">
                <div className="row">
                  <EntryTitle entry={t} />
                  <ConflictBadge count={c.derived.conflictCount.get(t.id) ?? 0} />
                  {t.changes.length > 0 && <span className="muted small">{t.changes.length} change{t.changes.length === 1 ? '' : 's'}</span>}
                  {c.draftById.has(t.id) && <span className="draft-tag">draft edits</span>}
                  {!c.derived.included.has(t.id) && <span className="muted small">after the viewed date</span>}
                </div>
                <p className="excerpt">{excerpt(entryText(t))}</p>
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
  if (!entry) {
    return (
      <div className="page">
        <p>That timeline entry doesn’t exist{c.draftById.has(id) ? ' yet — it is still a draft' : ''}.</p>
        {c.draftById.has(id) && <a href={href.editEntry(id)}>Open the draft</a>}
      </div>
    );
  }
  const refs = entryRefs(entry);
  const all = sortTimeline(c.settings.calendar, c.timeline);
  const idx = all.findIndex((t) => t.id === id);
  const prev = all[idx - 1];
  const next = all[idx + 1];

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
        {!c.readOnly && (
          <a className="btn" href={href.editEntry(entry.id)}>
            {c.draftById.has(entry.id) ? 'Resume draft' : 'Edit'}
          </a>
        )}
      </div>
      <DraftBanner id={entry.id} kind="timeline" />
      {!c.derived.included.has(entry.id) && (
        <p className="card notice">This entry is after the date you’re viewing, so its changes aren’t applied.</p>
      )}
      <p className="muted">
        <DateText date={entry.date} />
      </p>
      <div className="entry-blocks">
        {entry.blocks.map((b) => (
          <div key={b.id} className={'entry-block' + (b.threadIds.length ? ' is-beat' : '')}>
            <div className="prose">{b.text}</div>
            {b.threadIds.length > 0 && (
              <div className="beat-meta">
                <KnownMark known={b.known} />
                <BeatThreadChips threadIds={b.threadIds} beatId={b.id} />
              </div>
            )}
          </div>
        ))}
      </div>

      {entry.threadChanges.length > 0 && (
        <section>
          <h2>Thread changes</h2>
          <ul className="changes">
            {entry.threadChanges.map((ch) => {
              const conflict = c.derived.conflicts.get(ch.id) ?? null;
              return (
                <li key={ch.id} className={conflict ? 'has-conflict' : ''}>
                  <ThreadEventText ev={{ entry, change: ch, conflict }} showThread />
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
                  <EntityLink id={ch.entityId} /> – {field?.name ?? '(missing field)'} – <ChangeText change={ch} />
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
        {refs.length ? (
          <ul className="ref-list">
            {refs.map((r) => (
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
