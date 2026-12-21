// Detects entry names typed in prose. Only run when prose is saved (never retroactively).
// Matches entry *names* only (aliases are for search), case-insensitive, whole words,
// longest name first so "Greymarch Keep" wins over "Greymarch".
import type { Entity } from './types';

const WORD = /[\p{L}\p{N}_'’-]/u;

function isWordChar(ch: string | undefined): boolean {
  return !!ch && WORD.test(ch);
}

/** Where entry names occur in the text (whole words, longest name first, no overlaps), in text order. */
export function findMentions(
  text: string,
  entities: Pick<Entity, 'id' | 'name'>[],
  selfId?: string,
): { id: string; start: number; end: number }[] {
  if (!text.trim()) return [];
  const lower = text.toLowerCase();
  const taken = new Uint8Array(text.length);
  const found: { id: string; start: number; end: number }[] = [];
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
      if (taken.subarray(at, end).some((x) => x)) continue;
      taken.fill(1, at, end);
      found.push({ id, start: at, end });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/** Ids of the entries named in the text, in the order they first appear. */
export function detectReferences(text: string, entities: Pick<Entity, 'id' | 'name'>[], selfId?: string): string[] {
  return [...new Set(findMentions(text, entities, selfId).map((m) => m.id))];
}
