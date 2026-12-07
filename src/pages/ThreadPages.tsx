import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BeatThreadChips,
  ConflictBadge,
  DateText,
  EntityLink,
  EntryTitle,
  KnownMark,
  Picker,
  StatusBadge,
  ThreadLink,
  TypeTag,
} from '../components/common';
import { db } from '../lib/db';
import type { ThreadEvent, ThreadState } from '../lib/derive';
import { blocksOf, newId, THREAD_STATUSES, type Block, type Thread, type TimelineEntry } from '../lib/types';
import { href, navigate } from '../router';
import { useCampaign } from '../store';
import { useAutosaveDraft } from '../useDraft';
import { DraftBanner } from './EntityPage';

/** One line describing a status/side change. */
export function ThreadEventText({ ev, showThread }: { ev: ThreadEvent; showThread?: boolean }) {
  const ch = ev.change;
  const prefix = showThread ? (
    <>
      <ThreadLink id={ch.threadId} />:{' '}
    </>
  ) : null;
  switch (ch.op) {
    case 'status':
      return (
        <>
          {prefix}Status <StatusBadge status={ch.from ?? ''} /> → <StatusBadge status={ch.to} />
        </>
      );
    case 'motivation':
      return (
        <>
          {prefix}
          <EntityLink id={ch.entityId} /> now wants: <span className="motivation">“{ch.to}”</span>
          {ch.from && <span className="muted small"> (was “{ch.from}”)</span>}
        </>
      );
    case 'addSide':
      return (
        <>
          {prefix}
          <EntityLink id={ch.entityId} /> joins as a side{ch.to && <>: <span className="motivation">“{ch.to}”</span></>}
        </>
      );
    case 'removeSide':
      return (
        <>
          {prefix}
          <EntityLink id={ch.entityId} /> leaves this thread
        </>
      );
  }
}

/** Sessions since the thread was last touched (as of the viewed date). */
function sessionsSince(sorted: TimelineEntry[], last?: TimelineEntry): number | null {
  if (!last) return null;
  const i = sorted.indexOf(last);
  return sorted.slice(i + 1).filter((t) => t.kind === 'session').length;
}

export function ThreadsPage() {
  const c = useCampaign();
  const [filter, setFilter] = useState<'open' | 'all' | string>('open');
  const states = c.threads
    .map((t) => c.derived.threads.get(t.id)!)
    .filter(Boolean)
    .filter((ts) =>
      filter === 'all' ? true : filter === 'open' ? !['Resolved', 'Abandoned'].includes(ts.status) : ts.status === filter,
    )
    .sort((a, b) => {
      const ia = a.lastTouched ? c.derived.sorted.indexOf(a.lastTouched) : -1;
      const ib = b.lastTouched ? c.derived.sorted.indexOf(b.lastTouched) : -1;
      return ib - ia || a.thread.title.localeCompare(b.thread.title);
    });

  return (
    <div className="page">
      <div className="page-head">
        <h1>Threads</h1>
        {!c.readOnly && (
          <a className="btn primary" href={href.newThread()}>
            + New thread
          </a>
        )}
      </div>
      <div className="toolbar">
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="open">Open threads</option>
          <option value="all">All threads</option>
          {THREAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>
      {states.length === 0 ? (
        <p className="muted">
          {c.threads.length ? 'No threads match.' : 'No threads yet. Create one here, or tag a paragraph in a timeline entry with “+ thread”.'}
        </p>
      ) : (
        <table className="list">
          <thead>
            <tr>
              <th>Thread</th>
              <th>Status</th>
              <th>Sides</th>
              <th>Beats</th>
              <th>Last touched</th>
            </tr>
          </thead>
          <tbody>
            {states.map((ts) => {
              const since = sessionsSince(c.derived.sorted, ts.lastTouched);
              const conflicts = ts.events.filter((e) => e.conflict).length;
              return (
                <tr key={ts.thread.id}>
                  <td>
                    <a href={href.thread(ts.thread.id)}>{ts.thread.title || 'Untitled thread'}</a>{' '}
                    <ConflictBadge count={conflicts} />
                    {c.draftById.has(ts.thread.id) && <span className="draft-tag">draft edits</span>}
                    {ts.thread.premise && <div className="muted small clamp">{ts.thread.premise}</div>}
                  </td>
                  <td>
                    <StatusBadge status={ts.status} />
                  </td>
                  <td className="small">
                    {[...ts.sides.keys()].map((id, i) => (
                      <span key={id}>
                        {i > 0 && ', '}
                        <EntityLink id={id} />
                      </span>
                    ))}
                  </td>
                  <td>{ts.beats.length}</td>
                  <td className="small">
                    {ts.lastTouched ? (
                      <>
                        <DateText date={ts.lastTouched.date} />
                        <div className={'muted' + (since && since >= 3 ? ' stale' : '')}>
                          {since === 0 ? 'latest session' : `${since} session${since === 1 ? '' : 's'} ago`}
                        </div>
                      </>
                    ) : (
                      <span className="muted">never</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

function SideHistory({ ts, entityId }: { ts: ThreadState; entityId: string }) {
  const start = ts.thread.sides.find((s) => s.entityId === entityId);
  const evs = ts.events.filter((e) => 'entityId' in e.change && e.change.entityId === entityId);
  return (
    <ol className="history">
      {start && (
        <li className="muted small">
          Start: <span className="motivation">“{start.motivation}”</span>
        </li>
      )}
      {evs.map((e) => (
        <li key={e.change.id} className={e.conflict ? 'has-conflict' : ''} title={e.conflict ?? ''}>
          <DateText date={e.entry.date} /> — <ThreadEventText ev={e} />{' '}
          <a className="small" href={href.entry(e.entry.id)}>
            (open entry)
          </a>
        </li>
      ))}
    </ol>
  );
}

interface StoryGroup {
  entry: TimelineEntry;
  blocks: Block[];
  events: ThreadEvent[];
}

export function ThreadPage({ id, beatId }: { id: string; beatId?: string }) {
  const c = useCampaign();
  const [playersView, setPlayersView] = useState(false);
  const [openSide, setOpenSide] = useState<string | null>(null);
  const thread = c.threadById.get(id);
  const ts = c.derived.threads.get(id);

  useEffect(() => {
    if (!beatId) return;
    const el = document.getElementById(`beat-${beatId}`);
    el?.scrollIntoView({ block: 'center' });
  }, [beatId, playersView]);

  if (!thread || !ts) {
    return (
      <div className="page">
        <p>That thread doesn’t exist{c.draftById.has(id) ? ' yet — it is still a draft' : ''}.</p>
        {c.draftById.has(id) && <a href={href.editThread(id)}>Open the draft</a>}
      </div>
    );
  }

  // Story so far: beats and thread changes, grouped by timeline entry in in-world order.
  const groups = new Map<string, StoryGroup>();
  const slot = (entry: TimelineEntry) => {
    if (!groups.has(entry.id)) groups.set(entry.id, { entry, blocks: [], events: [] });
    return groups.get(entry.id)!;
  };
  for (const b of ts.beats) if (!playersView || b.block.known) slot(b.entry).blocks.push(b.block);
  if (!playersView) for (const ev of ts.events) slot(ev.entry).events.push(ev);
  const order = new Map(c.derived.sorted.map((t, i) => [t.id, i]));
  const story = [...groups.values()].sort((a, b) => (order.get(a.entry.id) ?? 0) - (order.get(b.entry.id) ?? 0));

  // Involved: names in its beats (only known beats in the players' view) and its sides.
  const involved = new Set<string>();
  for (const b of ts.beats) if (!playersView || b.block.known) for (const r of b.block.refs ?? []) involved.add(r);
  const sideIds = [...ts.sides.keys()];
  for (const s of sideIds) involved.delete(s);
  const involvedList = [...involved]
    .map((x) => c.entityById.get(x))
    .filter((e): e is NonNullable<typeof e> => !!e)
    .sort((a, b) => a.typeId.localeCompare(b.typeId) || a.name.localeCompare(b.name));
  const unknownCount = ts.beats.filter((b) => !b.block.known).length;
  const conflicts = ts.events.filter((e) => e.conflict).length;

  return (
    <div className="page thread-page">
      <div className="breadcrumb">
        <a href={href.threads()}>Threads</a> ›
      </div>
      <div className="page-head">
        <h1>{thread.title || 'Untitled thread'}</h1>
        <StatusBadge status={ts.status} />
        <ConflictBadge count={conflicts} />
        {!c.readOnly && (
          <a className="btn" href={href.editThread(id)}>
            {c.draftById.has(id) ? 'Resume draft' : 'Edit'}
          </a>
        )}
      </div>
      <DraftBanner id={id} kind="thread" />
      {thread.premise.trim() ? <div className="prose premise">{thread.premise}</div> : <p className="muted">No premise yet.</p>}

      <div className="entity-grid">
        <div className="main-col">
          <div className="row story-head">
            <h2>Story so far</h2>
            <span className="spacer" />
            <div className="seg" role="group" aria-label="Story view">
              <button className={!playersView ? 'on' : ''} onClick={() => setPlayersView(false)}>
                Everything
              </button>
              <button className={playersView ? 'on' : ''} onClick={() => setPlayersView(true)}>
                What the players know
              </button>
            </div>
          </div>
          {playersView && unknownCount > 0 && (
            <p className="muted small">
              {unknownCount} unknown beat{unknownCount === 1 ? '' : 's'} hidden.
            </p>
          )}
          {story.length === 0 ? (
            <p className="muted">
              No beats yet. In a timeline entry, use “+ thread” beside a paragraph to add it to this thread.
            </p>
          ) : (
            <ol className="story">
              {story.map((g) => (
                <li key={g.entry.id} className="story-group">
                  <div className="story-date row">
                    <DateText date={g.entry.date} /> <EntryTitle entry={g.entry} />
                  </div>
                  {g.blocks.map((b) => (
                    <div key={b.id} id={`beat-${b.id}`} className={'beat' + (b.id === beatId ? ' focus' : '') + (b.known ? '' : ' unknown')}>
                      <div className="beat-text prose">{b.text}</div>
                      <div className="beat-meta">
                        <KnownMark known={b.known} />
                        <BeatThreadChips threadIds={b.threadIds} beatId={b.id} exclude={id} />
                      </div>
                    </div>
                  ))}
                  {g.events.map((ev) => (
                    <div key={ev.change.id} className={'thread-event' + (ev.conflict ? ' has-conflict' : '')} title={ev.conflict ?? ''}>
                      <ThreadEventText ev={ev} />
                      {ev.conflict && <div className="conflict-msg">⚠ {ev.conflict}</div>}
                    </div>
                  ))}
                </li>
              ))}
            </ol>
          )}
        </div>

        <aside className="side-col">
          <section className="card">
            <h3>{c.asOf ? <>Sides as of <DateText date={c.asOf} /></> : 'Sides'}</h3>
            {sideIds.length === 0 ? (
              <p className="muted small">No sides. Add starting sides in Edit, or add one in a timeline entry with “+ Thread change”.</p>
            ) : (
              <ul className="plain sides">
                {sideIds.map((eid) => {
                  const e = c.entityById.get(eid);
                  const changes = ts.events.filter((ev) => 'entityId' in ev.change && ev.change.entityId === eid).length;
                  return (
                    <li key={eid}>
                      <div className="row">
                        <EntityLink id={eid} /> {e && <TypeTag typeId={e.typeId} />}
                        {changes > 0 && (
                          <button className="link-btn small" onClick={() => setOpenSide(openSide === eid ? null : eid)}>
                            history ({changes})
                          </button>
                        )}
                      </div>
                      <div className="motivation">{ts.sides.get(eid) || <span className="muted">(no motivation written)</span>}</div>
                      {openSide === eid && <SideHistory ts={ts} entityId={eid} />}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <section className="card">
            <h3>Involved</h3>
            {involvedList.length ? (
              <ul className="plain">
                {involvedList.map((e) => (
                  <li key={e.id}>
                    <EntityLink entity={e} /> <TypeTag typeId={e.typeId} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">Entries named in this thread’s beats appear here.</p>
            )}
          </section>
          <section className="card">
            <h3>Activity</h3>
            <p className="small">
              {ts.beats.length} beat{ts.beats.length === 1 ? '' : 's'} · {unknownCount} unknown to the players
              <br />
              {ts.lastTouched ? (
                <>
                  Last touched <DateText date={ts.lastTouched.date} /> (
                  {(() => {
                    const n = sessionsSince(c.derived.sorted, ts.lastTouched);
                    return n === 0 ? 'latest session' : `${n} session${n === 1 ? '' : 's'} ago`;
                  })()}
                  )
                </>
              ) : (
                'Not on the timeline yet'
              )}
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}

function isBlankThread(t: Thread): boolean {
  return !t.title.trim() && !t.premise.trim() && !t.sides.length;
}

export function ThreadEditor({ id }: { id?: string }) {
  const c = useCampaign();
  const existing = id ? c.threadById.get(id) : undefined;
  const saved = id ? c.draftById.get(id) : undefined;
  const [draft, setDraft] = useState<Thread>(
    () =>
      (saved?.kind === 'thread' ? structuredClone(saved.data) : undefined) ??
      (existing ? structuredClone(existing) : undefined) ?? {
        id: newId(),
        title: '',
        premise: '',
        status: 'Seeded',
        sides: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
  );
  const [error, setError] = useState('');
  const onFirstSave = useCallback(() => {
    if (!existing) history.replaceState(null, '', `#/thread/${draft.id}/edit`);
  }, [existing, draft.id]);
  const { finish } = useAutosaveDraft('thread', draft, existing, isBlankThread, onFirstSave);
  const sideIds = useMemo(() => new Set(draft.sides.map((s) => s.entityId)), [draft.sides]);

  if (id && !existing && !saved) return <div className="page"><p>That thread or draft doesn’t exist.</p></div>;

  const commit = async () => {
    if (!draft.title.trim()) return setError('Give the thread a title.');
    finish();
    await db.transaction('rw', db.threads, db.drafts, async () => {
      await db.threads.put({ ...draft, title: draft.title.trim(), sides: draft.sides.filter((s) => s.entityId), updatedAt: Date.now() });
      await db.drafts.delete(draft.id);
    });
    navigate(`/thread/${draft.id}`);
  };
  const discard = async () => {
    if (!confirm(existing ? 'Discard your unsaved edits?' : 'Discard this new thread?')) return;
    finish();
    await db.drafts.delete(draft.id);
    navigate(existing ? `/thread/${existing.id}` : '/threads');
  };
  const remove = async () => {
    if (!existing) return;
    const tagged = c.timeline.filter((t) => blocksOf(t).some((b) => b.threadIds.includes(existing.id)));
    if (!confirm(`Delete the thread “${existing.title}”?${tagged.length ? ` Its tag is removed from paragraphs in ${tagged.length} timeline entr${tagged.length === 1 ? 'y' : 'ies'} (the text stays).` : ''}`)) return;
    finish();
    await db.transaction('rw', db.threads, db.drafts, db.timeline, async () => {
      for (const t of tagged) {
        await db.timeline.put({ ...t, blocks: blocksOf(t).map((b) => ({ ...b, threadIds: b.threadIds.filter((x) => x !== existing.id) })) });
      }
      await db.threads.delete(existing.id);
      await db.drafts.delete(existing.id);
    });
    navigate('/threads');
  };

  return (
    <div className="page editor">
      <div className="page-head">
        <h1>{existing ? `Edit ${existing.title}` : 'New thread'}</h1>
        <span className="draft-tag">Draft</span>
      </div>
      <p className="muted small">Kept as a draft automatically. Beats are added from timeline entries, by tagging paragraphs.</p>
      {error && <p className="error">{error}</p>}
      <div className="form-grid">
        <label className="span2">
          Title
          <input autoFocus value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        </label>
        <label>
          Starting status <span className="muted small">(later changed in timeline entries)</span>
          <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
            {THREAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block">
        Premise
        <textarea
          rows={4}
          value={draft.premise}
          onChange={(e) => setDraft({ ...draft, premise: e.target.value })}
          placeholder="What is this situation? e.g. Aldric’s wife was murdered; the killer is still in town and doesn’t want to be found."
        />
      </label>
      <fieldset>
        <legend>Starting sides</legend>
        <p className="muted small">
          Who has a stake in this thread at the start, and what they want. Later sides and changes of heart are added
          in timeline entries.
        </p>
        {draft.sides.map((s, i) => (
          <div key={s.entityId || i} className="side-row">
            <span className="chip">
              <EntityLink id={s.entityId} />
              <button
                className="chip-x"
                aria-label="Remove side"
                onClick={() => setDraft({ ...draft, sides: draft.sides.filter((_, j) => j !== i) })}
              >
                ×
              </button>
            </span>
            <input
              className="grow"
              placeholder="What they want in this thread…"
              value={s.motivation}
              onChange={(e) => setDraft({ ...draft, sides: draft.sides.map((x, j) => (j === i ? { ...x, motivation: e.target.value } : x)) })}
            />
          </div>
        ))}
        <Picker
          placeholder="+ Add a side (character, faction…)"
          exclude={sideIds}
          onPick={(v) => v.t === 'ref' && setDraft({ ...draft, sides: [...draft.sides, { entityId: v.id, motivation: '' }] })}
        />
      </fieldset>
      <div className="actions">
        <button className="btn primary" onClick={commit}>
          Commit
        </button>
        <a className="btn" href={existing ? href.thread(existing.id) : href.drafts()}>
          Keep as draft &amp; close
        </a>
        <button className="btn" onClick={discard}>
          Discard draft
        </button>
        {existing && (
          <button className="btn danger right" onClick={remove}>
            Delete thread
          </button>
        )}
      </div>
    </div>
  );
}
