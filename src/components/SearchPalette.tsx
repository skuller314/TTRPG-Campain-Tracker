import { useEffect, useMemo, useRef, useState } from 'react';
import { describeState } from '../lib/derive';
import { searchEntities } from '../lib/search';
import type { Entity } from '../lib/types';
import { navigate } from '../router';
import { useCampaign } from '../store';
import { TypeTag } from './common';

/** Short line of key current facts shown under a search result. */
export function useKeyFacts() {
  const c = useCampaign();
  return (e: Entity): string => {
    const type = c.typeById.get(e.typeId);
    const state = c.derived.current.get(e.id) ?? {};
    const parts: string[] = [];
    if (e.parentId) parts.push('in ' + (c.entityById.get(e.parentId)?.name ?? '?'));
    for (const f of type?.fields ?? []) {
      if (parts.length >= 3) break;
      if (f.isLocation && f.tracked) {
        const w = c.derived.where.get(e.id);
        const place = w?.place ? c.entityById.get(w.place)?.name : w?.text;
        const via = w?.via.length ? ` (with ${c.entityById.get(w.via[0])?.name ?? '?'})` : '';
        if (place || via) parts.push((place ?? 'unknown') + via);
        continue;
      }
      const v = f.tracked ? state[f.id] : e.values[f.id];
      const text = describeState(v ?? null, c.entityById);
      if (text !== '(none)') parts.push(f.kind === 'choice' || f.isLocation ? text : `${f.name}: ${text}`);
    }
    return parts.join(' · ');
  };
}

export function SearchPalette({ onClose }: { onClose: () => void }) {
  const c = useCampaign();
  const facts = useKeyFacts();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  // Entries and threads in one list (threads match on their title), best matches first.
  type Item = { kind: 'entity'; id: string; name: string; aliases: string[]; typeId: string } | { kind: 'thread'; id: string; name: string; aliases: string[] };
  const hits = useMemo(() => {
    const pool: Item[] = [
      ...c.entities.map((e) => ({ kind: 'entity' as const, id: e.id, name: e.name, aliases: e.aliases, typeId: e.typeId })),
      ...c.threads.map((t) => ({ kind: 'thread' as const, id: t.id, name: t.title, aliases: [] })),
    ];
    return searchEntities(pool, q, 40);
  }, [c.entities, c.threads, q]);

  useEffect(() => {
    listRef.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const go = (item: Item) => {
    navigate(item.kind === 'thread' ? `/thread/${item.id}` : `/entity/${item.id}`);
    onClose();
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Search">
        <input
          autoFocus
          placeholder="Search names, aliases and threads…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, hits.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter' && hits[active]) go(hits[active].entity);
          }}
        />
        <ul className="palette-results" ref={listRef}>
          {q.trim() && hits.length === 0 && <li className="muted">No entries match “{q}”.</li>}
          {hits.map((h, i) => {
            const it = h.entity;
            const ent = it.kind === 'entity' ? c.entityById.get(it.id) : undefined;
            const ts = it.kind === 'thread' ? c.derived.threads.get(it.id) : undefined;
            return (
              <li key={it.id} className={i === active ? 'active' : ''} onMouseEnter={() => setActive(i)} onMouseDown={() => go(it)}>
                <div className="row">
                  <strong>{it.name}</strong>
                  {it.kind === 'entity' ? <TypeTag typeId={it.typeId} /> : <span className="tag tag-thread">Thread</span>}
                  {h.viaAlias && <span className="muted small">aka {h.viaAlias}</span>}
                </div>
                <div className="muted small">
                  {ent ? facts(ent) : ts ? [ts.status, [...ts.sides.keys()].map((x) => c.entityById.get(x)?.name).filter(Boolean).join(', ')].filter(Boolean).join(' · ') : ''}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="palette-hint muted small">↑↓ to move · Enter to open · Esc to close</div>
      </div>
    </div>
  );
}
