import { useState } from 'react';
import { EntityLink, StateView, WhereView } from '../components/common';
import type { Entity } from '../lib/types';
import { href } from '../router';
import { useCampaign } from '../store';

function Tree({ items, parentId, depth }: { items: Entity[]; parentId?: string; depth: number }) {
  const kids = items.filter((e) => (e.parentId ?? undefined) === parentId).sort((a, b) => a.name.localeCompare(b.name));
  if (!kids.length || depth > 12) return null;
  return (
    <ul className="tree">
      {kids.map((k) => (
        <li key={k.id}>
          <EntityLink entity={k} />
          <Tree items={items} parentId={k.id} depth={depth + 1} />
        </li>
      ))}
    </ul>
  );
}

export function TypeListPage({ typeId }: { typeId: string }) {
  const c = useCampaign();
  const [filter, setFilter] = useState('');
  const type = c.typeById.get(typeId);
  if (!type) return <div className="page"><p>Unknown type.</p></div>;
  const all = c.entities.filter((e) => e.typeId === typeId);
  const q = filter.trim().toLowerCase();
  const list = all
    .filter((e) => !q || e.name.toLowerCase().includes(q) || e.aliases.some((a) => a.toLowerCase().includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const cols = type.fields.slice(0, 5);

  // Treat entries whose parent is missing or of another type as roots in the tree view.
  const ids = new Set(all.map((e) => e.id));
  const treeItems = all.map((e) => (e.parentId && ids.has(e.parentId) ? e : { ...e, parentId: undefined }));

  return (
    <div className="page">
      <div className="page-head">
        <h1>{type.plural}</h1>
        <a className="btn primary" href={href.newEntity(type.id)}>
          + New {type.name}
        </a>
      </div>
      <input className="filter" placeholder={`Filter ${type.plural.toLowerCase()}…`} value={filter} onChange={(e) => setFilter(e.target.value)} />
      {type.hierarchical && !q && all.length > 0 && (
        <section className="card">
          <h3>Hierarchy</h3>
          <Tree items={treeItems} depth={0} />
        </section>
      )}
      {list.length === 0 ? (
        <p className="muted">{all.length ? 'Nothing matches.' : `No ${type.plural.toLowerCase()} yet.`}</p>
      ) : (
        <table className="list">
          <thead>
            <tr>
              <th>Name</th>
              {type.hierarchical && <th>Inside</th>}
              {cols.map((f) => (
                <th key={f.id}>{f.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((e) => {
              const state = c.derived.current.get(e.id) ?? {};
              return (
                <tr key={e.id}>
                  <td>
                    <EntityLink entity={e} />
                  </td>
                  {type.hierarchical && <td>{e.parentId ? <EntityLink id={e.parentId} /> : <span className="muted">—</span>}</td>}
                  {cols.map((f) => (
                    <td key={f.id}>
                      {f.isLocation && f.tracked ? (
                        <WhereView where={c.derived.where.get(e.id)} />
                      ) : (
                        <StateView state={f.tracked ? state[f.id] : e.values[f.id]} />
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
