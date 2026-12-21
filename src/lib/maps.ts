// Small helpers for map pins.
import type { Pin } from './types';

export type KeyPin = Extract<Pin, { kind: 'key' }>;

/** Natural order for key labels: 1, 2, 10 and A, B, AA. */
export function byLabel(a: KeyPin, b: KeyPin): number {
  return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' });
}

/** The label after the last key added: 3 → 4, C → D, Z → AA, B7 → B8; 1 if there are none. */
export function nextLabel(pins: Pin[]): string {
  const last = pins.filter((p): p is KeyPin => p.kind === 'key').at(-1)?.label.trim();
  if (!last) return '1';
  const num = /^(.*?)(\d+)$/.exec(last);
  if (num) return num[1] + (Number(num[2]) + 1);
  if (/^[A-Z]+$/.test(last) || /^[a-z]+$/.test(last)) {
    // Count in letters: C → D, Z → AA, AZ → BA.
    const [a, z] = last === last.toUpperCase() ? ['A', 'Z'] : ['a', 'z'];
    const chars = [...last];
    let i = chars.length - 1;
    while (i >= 0 && chars[i] === z) chars[i--] = a;
    if (i < 0) chars.unshift(a);
    else chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1);
    return chars.join('');
  }
  return last + ' 2';
}
