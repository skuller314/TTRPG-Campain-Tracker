// Detects entry names typed in prose. Only run when prose is saved (never retroactively).
// Matches entry *names* only (aliases are for search), case-insensitive, whole words,
// longest name first so "Greymarch Keep" wins over "Greymarch".
import type { Entity } from './types';

const WORD = /[\p{L}\p{N}_'’-]/u;

function isWordChar(ch: string | undefined): boolean {
  return !!ch && WORD.test(ch);
}

export function detectReferences(
  text: string,
  entities: Pick<Entity, 'id' | 'name'>[],
  selfId?: string,
): string[] {
  if (!text.trim()) return [];
  const lower = text.toLowerCase();
  const taken = new Uint8Array(text.length);
  const found: string[] = [];
  const seen = new Set<string>();
  const candidates = entities
    .filter((e) => e.id !== selfId && e.name.trim().length > 0)
    .map((e) => ({ id: e.id, needle: e.name.trim().toLowerCase() }))
    .sort((a, b) => b.needle.length - a.needle.length);

  for (const { id, needle } of candidates) {
    let from = 0;
    while (from <= lower.length - needle.length) {
      const at = lower.indexOf(needle, from);
      if (at < 0) break;
      const end = at + needle.length;
      from = at + 1;
      // whole word: the characters on either side must not be word characters.
      // A trailing possessive ('s) is allowed: "Varric's".
      const before = text[at - 1];
      let after = text[end];
      if ((after === "'" || after === '’') && /s/i.test(text[end + 1] ?? '') && !isWordChar(text[end + 2])) {
        after = ' ';
      }
      if (isWordChar(before) || isWordChar(after)) continue;
      let overlap = false;
      for (let i = at; i < end; i++) if (taken[i]) { overlap = true; break; }
      if (overlap) continue;
      for (let i = at; i < end; i++) taken[i] = 1;
      if (!seen.has(id)) {
        seen.add(id);
        found.push(id);
      }
    }
  }
  // Keep the order in which names first appear in the text.
  const firstPos = new Map<string, number>();
  for (const { id, needle } of candidates) {
    if (seen.has(id)) firstPos.set(id, lower.indexOf(needle));
  }
  return found.sort((a, b) => (firstPos.get(a) ?? 0) - (firstPos.get(b) ?? 0));
}
