import { useState } from 'react';
import {
  ConflictBadge,
  DateText,
  EntityLink,
  EntryTitle,
  StateView,
  TypeTag,
  StatusBadge,
  ThreadLink,
  ValueView,
  WhereView,
  entryLabel,
} from '../components/common';
import { db } from '../lib/db';
import { ancestors, locationField, presentAt, type HistoryItem, type ThreadState, type WhereaboutsItem } from '../lib/derive';
import type { Entity, TimelineEntry } from '../lib/types';
import { href } from '../router';
import { useCampaign } from '../store';

export function ChangeText({ item }: { item: Pick<HistoryItem, 'change' | 'before'> }) {
  const { change } = item;
  if (change.op === 'add') return <><span className="op">+ joins</span> <ValueView value={change.to} /></>;
  if (change.op === 'remove') return <><span className="op">− leaves</span> <ValueView value={change.to} /></>;
  return (
    <>
      <ValueView value={change.from} /> <span className="op">→</span> <ValueView value={change.to} />
    </>
  );
}

function LocationTree({ rootId, depth = 0 }: { rootId: string; depth?: number }) {
  const c = useCampaign();
  const children = c.entities
    .filter((e) => e.parentId === rootId)
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!children.length || depth > 12) return null;
  return (
    <ul className="tree">
      {children.map((ch) => (
        <li key={ch.id}>
          <EntityLink entity={ch} />
          <LocationTree rootId={ch.id} depth={depth + 1} />
        </li>
      ))}
    </ul>
  );
}

/** Who and what travels with this entry (party members, carried items), nested. */
function WithTree({ carrierId, depth = 0, seen = new Set<string>() }: { carrierId: string; depth?: number; seen?: Set<string> }) {
  const c = useCampaign();
  const ids = (c.derived.withThem.get(carrierId) ?? []).filter((id) => !seen.has(id));
  if (!ids.length || depth > 12) return null;
  const next = new Set([...seen, carrierId]);
  const list = ids.map((id) => c.entityById.get(id)!).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <ul className="tree">
      {list.map((e) => (
        <li key={e.id}>
          <EntityLink entity={e} /> <TypeTag typeId={e.typeId} />
          <WithTree carrierId={e.id} depth={depth + 1} seen={next} />
        </li>
      ))}
    </ul>
  );
}

function DraftBanner({ id, kind }: { id: string; kind: 'entity' | 'timeline' | 'thread' }) {
  const c = useCampaign();
  if (!c.draftById.has(id)) return null;
  const label = { entity: 'entry', timeline: 'timeline entry', thread: 'thread' }[kind];
  const resume = { entity: href.editEntity, timeline: href.editEntry, thread: href.editThread }[kind](id);
  return (
    <div className="card notice row">
      <span>You have unsaved draft edits to this {label}.</span>
      {!c.readOnly && (
        <a className="btn small" href={resume}>
          Resume draft
        </a>
      )}
      <button
        className="btn small ghost"
        onClick={() => confirm('Discard the draft edits?') && db.drafts.delete(id)}
      >
        Discard
      </button>
    </div>
  );
}
export { DraftBanner };

export function EntityPage({ id }: { id: string }) {
  const c = useCampaign();
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const entity = c.entityById.get(id);
  if (!entity) {
    return (
      <div className="page">
        <p>That entry doesn’t exist{c.draftById.has(id) ? ' yet — it is still a draft' : ' (it may have been deleted)'}.</p>
        {c.draftById.has(id) && <a href={href.editEntity(id)}>Open the draft</a>}
      </div>
    );
  }
  const type = c.typeById.get(entity.typeId);
  const state = c.derived.current.get(entity.id) ?? {};
  const locField = locationField(type);
  const staticFields = type?.fields.filter((f) => !f.tracked) ?? [];
  const trackedFields = type?.fields.filter((f) => f.tracked) ?? [];
  const chain = ancestors(c.entityById, entity);
  const present = type?.hierarchical ? presentAt(c.entities, c.derived.where, entity.id) : [];
  const conns = c.conns.get(entity.id) ?? [];
  const refBy = c.referencedBy.get(entity.id) ?? { entities: [], timeline: [] };
  const whereHist = c.derived.whereHistory.get(entity.id) ?? [];
  const hasDraft = c.draftById.has(entity.id);

  // Timeline appearances: entries that change this entity, move it via a group/carrier, or name it.
  type Appearance = { entry: TimelineEntry; items: HistoryItem[]; moved?: WhereaboutsItem; mentioned: boolean };
  const appearances = new Map<string, Appearance>();
  const slot = (entry: TimelineEntry) => {
    if (!appearances.has(entry.id)) appearances.set(entry.id, { entry, items: [], mentioned: false });
    return appearances.get(entry.id)!;
  };
  for (const f of trackedFields) {
    for (const h of c.derived.history.get(`${entity.id}:${f.id}`) ?? []) slot(h.entry).items.push(h);
  }
  for (const w of whereHist) if (!w.direct) slot(w.entry).moved = w;
  for (const t of refBy.timeline) slot(t).mentioned = true;
  const order = new Map(c.derived.sorted.map((t, i) => [t.id, i]));
  const appearanceList = [...appearances.values()].sort((a, b) => (order.get(a.entry.id) ?? 0) - (order.get(b.entry.id) ?? 0));

  const connGroups = new Map<string, Entity[]>();
  for (const x of conns) {
    const key = `${c.typeById.get(x.entity.typeId)?.plural ?? '?'} — ${x.field.name}`;
    if (!connGroups.has(key)) connGroups.set(key, []);
    connGroups.get(key)!.push(x.entity);
  }
  const hasCompany = (c.derived.withThem.get(entity.id) ?? []).length > 0;
  // Threads: where this entry is a side (with its current motivation), or is named in a beat.
  const entityThreads = { sides: [] as { ts: ThreadState; motivation: string }[], mentioned: [] as ThreadState[] };
  for (const ts of c.derived.threads.values()) {
    if (ts.sides.has(entity.id)) entityThreads.sides.push({ ts, motivation: ts.sides.get(entity.id)! });
    else if (ts.beats.some((b) => b.block.refs?.includes(entity.id))) entityThreads.mentioned.push(ts);
  }

  return (
    <div className="page entity-page">
      {chain.length > 0 && (
        <div className="breadcrumb">
          {chain.map((a) => (
            <span key={a.id}>
              <EntityLink entity={a} /> ›{' '}
            </span>
          ))}
        </div>
      )}
      <div className="page-head">
        <h1>{entity.name}</h1>
        <TypeTag typeId={entity.typeId} />
        {!c.readOnly && (
          <a className="btn" href={href.editEntity(entity.id)}>
            {hasDraft ? 'Resume draft' : 'Edit'}
          </a>
        )}
      </div>
      {entity.aliases.length > 0 && <p className="muted">Also known as: {entity.aliases.join(', ')}</p>}
      <DraftBanner id={entity.id} kind="entity" />

      <div className="entity-grid">
        <div className="main-col">
          {entity.prose.trim() ? (
            <div className="prose">{entity.prose}</div>
          ) : (
            <p className="muted">No description yet.</p>
          )}

          {appearanceList.length > 0 && (
            <section>
              <h2>Timeline</h2>
              <ul className="appearances">
                {appearanceList.map(({ entry, items, moved, mentioned }) => (
                  <li key={entry.id}>
                    <div className="row">
                      <DateText date={entry.date} /> <EntryTitle entry={entry} />
                      <ConflictBadge count={items.filter((i) => i.conflict).length} />
                      {mentioned && items.length === 0 && !moved && <span className="muted small">mentioned</span>}
                    </div>
                    {items.map((h) => (
                      <div key={h.change.id} className={'change-line' + (h.conflict ? ' has-conflict' : '')}>
                        {c.field(entity.typeId, h.change.fieldId)?.name ?? '?'}: <ChangeText item={h} />
                      </div>
                    ))}
                    {moved && (
                      <div className="change-line">
                        Moved to <WhereView where={moved.where} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="refs">
            <h2>References</h2>
            {entity.refs.length ? (
              <ul className="ref-list">
                {entity.refs.map((r) => (
                  <li key={r}>
                    <EntityLink id={r} /> {c.entityById.get(r) && <TypeTag typeId={c.entityById.get(r)!.typeId} />}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">No other entries are named in this description.</p>
            )}
            <h2>Referenced by</h2>
            {refBy.entities.length + refBy.timeline.length ? (
              <ul className="ref-list">
                {refBy.entities.map((e) => (
                  <li key={e.id}>
                    <EntityLink entity={e} /> <TypeTag typeId={e.typeId} />
                  </li>
                ))}
                {refBy.timeline.map((t) => (
                  <li key={t.id}>
                    <EntryTitle entry={t} /> <span className="muted small"><DateText date={t.date} /></span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">Nothing names this entry yet.</p>
            )}
          </section>
        </div>

        <aside className="side-col">
          {staticFields.length > 0 && (
            <section className="card">
              <h3>Details</h3>
              <dl>
                {staticFields.map((f) => (
                  <div key={f.id} className="dl-row">
                    <dt>{f.name}</dt>
                    <dd>
                      <StateView state={entity.values[f.id]} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {trackedFields.length > 0 && (
            <section className="card">
              <h3>{c.asOf ? <>State as of <DateText date={c.asOf} /></> : 'Current state'}</h3>
              <dl>
                {trackedFields.map((f) => {
                  const hist = c.derived.history.get(`${entity.id}:${f.id}`) ?? [];
                  const isLoc = f.id === locField?.id;
                  const count = isLoc ? whereHist.length : hist.length;
                  const open = openHistory === f.id;
                  return (
                    <div key={f.id} className="dl-row">
                      <dt>
                        {count > 0 ? (
                          <button className="link-btn" onClick={() => setOpenHistory(open ? null : f.id)}>
                            {f.name} <span className="muted small">({count})</span>
                          </button>
                        ) : (
                          f.name
                        )}
                      </dt>
                      <dd>
                        {isLoc ? <WhereView where={c.derived.where.get(entity.id)} /> : <StateView state={state[f.id]} />}
                        <ConflictBadge count={hist.filter((h) => h.conflict).length} />
                      </dd>
                      {open && !isLoc && (
                        <ol className="history">
                          <li className="muted small">
                            Start: <StateView state={entity.values[f.id] ?? null} />
                          </li>
                          {hist.map((h) => (
                            <li key={h.change.id} className={h.conflict ? 'has-conflict' : ''} title={h.conflict ?? ''}>
                              <DateText date={h.entry.date} /> — <ChangeText item={h} />{' '}
                              <a className="small" href={href.entry(h.entry.id)}>
                                ({entryLabel(h.entry)})
                              </a>
                            </li>
                          ))}
                        </ol>
                      )}
                      {open && isLoc && (
                        <ol className="history">
                          <li className="muted small">
                            Start: <WhereView where={c.derived.whereStart.get(entity.id)} />
                          </li>
                          {whereHist.map((w) => (
                            <li key={w.entry.id}>
                              <DateText date={w.entry.date} /> — <WhereView where={w.where} />
                              {!w.direct && <span className="muted small"> (moved with {w.where.via.length ? <EntityLink id={w.where.via[w.where.via.length - 1]} /> : 'group'})</span>}{' '}
                              <a className="small" href={href.entry(w.entry.id)}>
                                ({entryLabel(w.entry)})
                              </a>
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  );
                })}
              </dl>
            </section>
          )}
          {(entityThreads.sides.length > 0 || entityThreads.mentioned.length > 0) && (
            <section className="card">
              <h3>Threads</h3>
              <ul className="plain">
                {entityThreads.sides.map(({ ts, motivation }) => (
                  <li key={ts.thread.id}>
                    <ThreadLink id={ts.thread.id} /> <StatusBadge status={ts.status} />
                    <div className="motivation small">{motivation || <span className="muted">side (no motivation written)</span>}</div>
                  </li>
                ))}
                {entityThreads.mentioned.map((ts) => (
                  <li key={ts.thread.id}>
                    <ThreadLink id={ts.thread.id} /> <StatusBadge status={ts.status} />{' '}
                    <span className="muted small">appears in its beats</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {hasCompany && (
            <section className="card">
              <h3>With {entity.name}</h3>
              <WithTree carrierId={entity.id} />
            </section>
          )}
          {type?.hierarchical && (
            <section className="card">
              <h3>Contains</h3>
              {c.entities.some((e) => e.parentId === entity.id) ? (
                <LocationTree rootId={entity.id} />
              ) : (
                <p className="muted small">No places inside this one yet.</p>
              )}
              {!c.readOnly && (
                <p className="small">
                  <a href={href.newEntity(entity.typeId) + '?parent=' + entity.id}>+ Add a place inside</a>
                </p>
              )}
            </section>
          )}
          {type?.hierarchical && (
            <section className="card">
              <h3>Present here</h3>
              {present.length ? (
                <ul className="plain">
                  {present
                    .sort((a, b) => a.entity.name.localeCompare(b.entity.name))
                    .map((p) => (
                      <li key={p.entity.id}>
                        <EntityLink entity={p.entity} /> <TypeTag typeId={p.entity.typeId} />
                        <span className="muted small">
                          {p.where.place !== entity.id && (
                            <>
                              {' '}
                              in <EntityLink id={p.where.place!} />
                            </>
                          )}
                          {p.where.via.length > 0 && (
                            <>
                              {' '}
                              with <EntityLink id={p.where.via[0]} />
                            </>
                          )}
                        </span>
                      </li>
                    ))}
                </ul>
              ) : (
                <p className="muted small">Nobody is here{c.asOf ? ' at this point' : ' now'}.</p>
              )}
            </section>
          )}
          {connGroups.size > 0 && (
            <section className="card">
              <h3>Connected</h3>
              {[...connGroups.entries()].map(([label, list]) => (
                <div key={label} className="conn-group">
                  <div className="muted small">{label}</div>
                  <ul className="plain">
                    {list
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((e) => (
                        <li key={e.id}>
                          <EntityLink entity={e} />
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
