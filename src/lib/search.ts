// Global search: case-insensitive substring match on names and aliases. No fuzzy matching.
export interface Searchable {
  name: string;
  aliases: string[];
}

export interface SearchHit<T extends Searchable = import('./types').Entity> {
  entity: T;
  /** the alias that matched, if the match was not on the name */
  viaAlias?: string;
  rank: number;
}

export function searchEntities<T extends Searchable>(entities: T[], query: string, limit = 30): SearchHit<T>[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: SearchHit<T>[] = [];
  for (const e of entities) {
    const name = e.name.toLowerCase();
    let rank = -1;
    let viaAlias: string | undefined;
    if (name === q) rank = 0;
    else if (name.startsWith(q)) rank = 1;
    else if (name.split(/\s+/).some((w) => w.startsWith(q))) rank = 2;
    else if (name.includes(q)) rank = 4;
    for (const a of e.aliases) {
      const al = a.toLowerCase();
      let r = -1;
      if (al === q) r = 1;
      else if (al.startsWith(q) || al.split(/\s+/).some((w) => w.startsWith(q))) r = 3;
      else if (al.includes(q)) r = 5;
      if (r >= 0 && (rank < 0 || r < rank)) {
        rank = r;
        viaAlias = a;
      }
    }
    if (rank >= 0) hits.push({ entity: e, viaAlias, rank });
  }
  hits.sort((a, b) => a.rank - b.rank || a.entity.name.localeCompare(b.entity.name));
  return hits.slice(0, limit);
}
