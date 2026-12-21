import { useEffect, useState } from 'react';

export interface Route {
  parts: string[];
  query: URLSearchParams;
  /** increments on every navigation, so revisiting the same address gives a fresh page */
  nonce: number;
}

function parse(hash: string, nonce: number): Route {
  const raw = hash.replace(/^#\/?/, '');
  const [path, qs = ''] = raw.split('?');
  return {
    parts: path.split('/').filter(Boolean).map(decodeURIComponent),
    query: new URLSearchParams(qs),
    nonce,
  };
}

/** Minimal hash router: "#/entity/123?x=1" -> { parts: ["entity","123"], query }. */
export function useRoute(): Route {
  const [state, setState] = useState(() => ({ hash: window.location.hash, nonce: 0 }));
  useEffect(() => {
    const on = () => {
      setState((s) => ({ hash: window.location.hash, nonce: s.nonce + 1 }));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return parse(state.hash, state.nonce);
}

export function navigate(path: string): void {
  window.location.hash = path.startsWith('/') ? path : '/' + path;
}

export const href = {
  home: () => '#/',
  type: (typeId: string) => `#/type/${typeId}`,
  entity: (id: string) => `#/entity/${id}`,
  editEntity: (id: string) => `#/entity/${id}/edit`,
  newEntity: (typeId: string) => `#/new/${typeId}`,
  timeline: () => '#/timeline',
  entry: (id: string) => `#/timeline/${id}`,
  editEntry: (id: string) => `#/timeline/${id}/edit`,
  newEntry: () => '#/timeline/new',
  setup: () => '#/setup',
  drafts: () => '#/drafts',
  threads: () => '#/threads',
  thread: (id: string, beatId?: string) => `#/thread/${id}${beatId ? `?beat=${beatId}` : ''}`,
  editThread: (id: string) => `#/thread/${id}/edit`,
  newThread: () => '#/threads/new',
  map: (locationId: string) => `#/map/${locationId}`,
  editMap: (locationId: string) => `#/map/${locationId}/edit`,
};
