import { useState } from 'react';
import {
  ConflictBadge,
  DateText,
  EntityLink,
  EntryTitle,
  StateView,
  TypeTag,
  ValueView,
  entryLabel,
} from '../components/common';
import { ancestors, presentAt, type HistoryItem } from '../lib/derive';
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

export function EntityPage({ id }: { id: string }) {
  const c = useCampaign();
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const entity = c.entityById.get(id);
  if (!entity) return <div className="page"><p>That entry doesn’t exist (it may have been deleted).</p></div>;
  const type = c.typeById.get(entity.typeId);
  const state = c.derived.current.get(entity.id) ?? {};
  const staticFields = type?.fields.filter((f) => !f.tracked) ?? [];
  const trackedFields = type?.fields.filter((f) => f.tracked) ?? [];
  const chain = ancestors(c.entityById, entity);
  const present = type?.hierarchical ? presentAt(c.entities, c.conns, entity.id) : [];
  const conns = (c.conns.get(entity.id) ?? []).filter((x) => !x.field.isLocation || !type?.hierarchical);
  const refBy = c.referencedBy.get(entity.id) ?? { entities: [], timeline: [] };

  // Timeline appearances: entries that change this entity, or name it in the summary.
  const appearances = new Map<string, { entry: TimelineEntry; items: HistoryItem[]; mentioned: boolean }>();
  for (const f of trackedFields) {
    for (const h of c.derived.history.get(`${entity.id}:${f.id}`) ?? []) {
      const a = appearances.get(h.entry.id) ?? { entry: h.entry, items: [], mentioned: false };
      a.items.push(h);
      appearances.set(h.entry.id, a);
    }
  }
  for (const t of refBy.timeline) {
    const a = appearances.get(t.id) ?? { entry: t, items: [], mentioned: false };
    a.mentioned = true;
    appearances.set(t.id, a);
  }
  const appearanceList = [...appearances.values()].sort(
    (a, b) => c.derived.sorted.indexOf(a.entry) - c.derived.sorted.indexOf(b.entry),
  );

  // Group connections by field for readability: "Factions: (members)", "Holder: …"
  const connGroups = new Map<string, Entity[]>();
  for (const x of conns) {
    const key = `${c.typeById.get(x.entity.typeId)?.plural ?? '?'} — ${x.field.name}`;
    if (!connGroups.has(key)) connGroups.set(key, []);
    connGroups.get(key)!.push(x.entity);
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
        <a className="btn" href={href.editEntity(entity.id)}>
          Edit
        </a>
      </div>
      {entity.aliases.length > 0 && <p className="muted">Also known as: {entity.aliases.join(', ')}</p>}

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
                {appearanceList.map(({ entry, items, mentioned }) => (
                  <li key={entry.id}>
                    <div className="row">
                      <DateText date={entry.date} /> <EntryTitle entry={entry} />
                      <ConflictBadge count={items.filter((i) => i.conflict).length} />
                      {mentioned && items.length === 0 && <span className="muted small">mentioned</span>}
                    </div>
                    {items.map((h) => (
                      <div key={h.change.id} className={'change-line' + (h.conflict ? ' has-conflict' : '')}>
                        {c.field(entity.typeId, h.change.fieldId)?.name ?? '?'}: <ChangeText item={h} />
                      </div>
                    ))}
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
              <h3>Current state</h3>
              <dl>
                {trackedFields.map((f) => {
                  const hist = c.derived.history.get(`${entity.id}:${f.id}`) ?? [];
                  const key = f.id;
                  return (
                    <div key={f.id} className="dl-row">
                      <dt>
                        {hist.length > 0 ? (
                          <button className="link-btn" onClick={() => setOpenHistory(openHistory === key ? null : key)}>
                            {f.name} <span className="muted small">({hist.length})</span>
                          </button>
                        ) : (
                          f.name
                        )}
                      </dt>
                      <dd>
                        <StateView state={state[f.id]} />
                        <ConflictBadge count={hist.filter((h) => h.conflict).length} />
                      </dd>
                      {openHistory === key && (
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
                    </div>
                  );
                })}
              </dl>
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
              <p className="small">
                <a href={href.newEntity(entity.typeId) + '?parent=' + entity.id}>+ Add a place inside</a>
              </p>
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
                      <li key={p.entity.id + p.field.id}>
                        <EntityLink entity={p.entity} /> <TypeTag typeId={p.entity.typeId} />
                        {p.targetId !== entity.id && (
                          <span className="muted small">
                            {' '}
                            in <EntityLink id={p.targetId} />
                          </span>
                        )}
                      </li>
                    ))}
                </ul>
              ) : (
                <p className="muted small">Nobody is currently here.</p>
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
