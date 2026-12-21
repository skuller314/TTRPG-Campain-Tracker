// Keeps one draft per entry in the drafts table, saved automatically shortly after each edit,
// when the editor closes (e.g. clicking a link), and when the tab is hidden or closed.
import { useCallback, useEffect, useRef } from 'react';
import { db } from './lib/db';
import type { Draft, Entity, MapDoc, Thread, TimelineEntry } from './lib/types';
import { navigate } from './router';

/** JSON with sorted keys, so key order never makes two equal objects look different. */
function stable(v: unknown): string {
  return JSON.stringify(v, (_k, val) =>
    val && typeof val === 'object' && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val).sort(([a], [b]) => a.localeCompare(b)))
      : val,
  );
}

function sameContent<T extends { updatedAt: number }>(a: T, b: T): boolean {
  return stable({ ...a, updatedAt: 0 }) === stable({ ...b, updatedAt: 0 });
}

type Kind<T> = T extends Entity ? 'entity' : T extends Thread ? 'thread' : T extends MapDoc ? 'map' : 'timeline';

export function useAutosaveDraft<T extends Entity | TimelineEntry | Thread | MapDoc>(
  kind: Kind<T>,
  data: T,
  committed: T | undefined,
  isBlank: (d: T) => boolean,
  onFirstSave?: () => void,
) {
  const latest = useRef(data);
  latest.current = data;
  const committedRef = useRef(committed);
  committedRef.current = committed;
  const done = useRef(false);
  const savedOnce = useRef(false);
  const pending = useRef(false);

  const flush = useCallback(async () => {
    if (done.current || !pending.current) return;
    pending.current = false;
    const d = latest.current;
    const base = committedRef.current;
    // No draft when nothing differs from the committed version, or a new entry is still empty.
    if (base ? sameContent(d, base) : isBlank(d)) {
      await db.drafts.delete(d.id);
      return;
    }
    const draft = { id: d.id, kind, isNew: !base, data: d, updatedAt: Date.now() } as Draft;
    await db.drafts.put(draft);
    if (!savedOnce.current) {
      savedOnce.current = true;
      onFirstSave?.();
    }
  }, [kind, isBlank, onFirstSave]);

  useEffect(() => {
    pending.current = true;
    const t = setTimeout(flush, 400);
    return () => clearTimeout(t);
  }, [data, flush]);

  useEffect(() => {
    const onHide = () => void flush();
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
      void flush(); // leaving the editor (e.g. clicking a link) keeps the work
    };
  }, [flush]);

  /**
   * Ends editing: runs `work` (writing the committed version, or deleting it) and removes the
   * draft in one transaction, then goes to `to`. With no work, the draft is simply discarded.
   */
  const close = useCallback(async (to: string, work?: () => Promise<unknown>) => {
    done.current = true; // so leaving the editor doesn't save the draft again
    await db.transaction('rw', db.tables, async () => {
      await work?.();
      await db.drafts.delete(latest.current.id);
    });
    navigate(to);
  }, []);

  return { close };
}
