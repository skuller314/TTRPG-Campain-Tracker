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
  const hits = useMemo(() => searchEntities(c.entities, q, 40), [c.entities, q]);

  useEffect(() => {
    listRef.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const go = (id: string) => {
    navigate(`/entity/${id}`);
    onClose();
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Search">
        <input
          autoFocus
          placeholder="Search names and aliases…"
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
            } else if (e.key === 'Enter' && hits[active]) go(hits[active].entity.id);
          }}
        />
        <ul className="palette-results" ref={listRef}>
          {q.trim() && hits.length === 0 && <li className="muted">No entries match “{q}”.</li>}
          {hits.map((h, i) => (
            <li
              key={h.entity.id}
              className={i === active ? 'active' : ''}
              onMouseEnter={() => setActive(i)}
              onMouseDown={() => go(h.entity.id)}
            >
              <div className="row">
                <strong>{h.entity.name}</strong>
                <TypeTag typeId={h.entity.typeId} />
                {h.viaAlias && <span className="muted small">aka {h.viaAlias}</span>}
              </div>
              <div className="muted small">{facts(h.entity)}</div>
            </li>
          ))}
        </ul>
        <div className="palette-hint muted small">↑↓ to move · Enter to open · Esc to close</div>
      </div>
    </div>
  );
}
