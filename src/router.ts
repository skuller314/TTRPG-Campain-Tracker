import { useEffect, useState } from 'react';

export interface Route {
  parts: string[];
  query: URLSearchParams;
}

function parse(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '');
  const [path, qs = ''] = raw.split('?');
  return {
    parts: path.split('/').filter(Boolean).map(decodeURIComponent),
    query: new URLSearchParams(qs),
  };
}

/** Minimal hash router: "#/entity/123?x=1" -> { parts: ["entity","123"], query }. */
export function useRoute(): Route {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const on = () => {
      setHash(window.location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return parse(hash);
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
};
