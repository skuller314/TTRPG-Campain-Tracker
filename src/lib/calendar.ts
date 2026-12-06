import type { CalendarConfig, GameDate } from './types';

export const DEFAULT_CALENDAR: CalendarConfig = {
  months: [
    { name: 'Hammer', days: 30 },
    { name: 'Midwinter', days: 1, intercalary: true },
    { name: 'Alturiak', days: 30 },
    { name: 'Ches', days: 30 },
    { name: 'Tarsakh', days: 30 },
    { name: 'Greengrass', days: 1, intercalary: true },
    { name: 'Mirtul', days: 30 },
    { name: 'Kythorn', days: 30 },
    { name: 'Flamerule', days: 30 },
    { name: 'Midsummer', days: 1, intercalary: true },
    { name: 'Eleasis', days: 30 },
    { name: 'Eleint', days: 30 },
    { name: 'Highharvestide', days: 1, intercalary: true },
    { name: 'Marpenoth', days: 30 },
    { name: 'Uktar', days: 30 },
    { name: 'Feast of the Moon', days: 1, intercalary: true },
    { name: 'Nightal', days: 30 },
  ],
  weekdays: ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'],
  eraLabel: 'DR',
  epochWeekday: 0,
};

export function daysInYear(cal: CalendarConfig): number {
  return cal.months.reduce((s, m) => s + Math.max(1, m.days), 0);
}

/** Day ordinal used for sorting and comparisons. Robust to a date whose month no longer exists. */
export function toOrdinal(cal: CalendarConfig, d: GameDate): number {
  const months = cal.months.length ? cal.months : [{ name: '?', days: 1 }];
  const m = Math.min(Math.max(d.month, 0), months.length - 1);
  let before = 0;
  for (let i = 0; i < m; i++) before += Math.max(1, months[i].days);
  return d.year * daysInYear(cal) + before + (d.day - 1);
}

export function compareDates(cal: CalendarConfig, a: GameDate, b: GameDate): number {
  return toOrdinal(cal, a) - toOrdinal(cal, b);
}

export function formatDate(cal: CalendarConfig, d: GameDate): string {
  const month = cal.months[d.month];
  if (!month) return `Day ${d.day}, month ${d.month + 1}, ${d.year} ${cal.eraLabel}`.trim();
  const year = `${d.year}${cal.eraLabel ? ' ' + cal.eraLabel : ''}`;
  if (month.days <= 1) return `${month.name}, ${year}`;
  return `${d.day} ${month.name}, ${year}`;
}

export function weekdayOf(cal: CalendarConfig, d: GameDate): string | null {
  if (!cal.weekdays.length) return null;
  const month = cal.months[d.month];
  if (month?.intercalary) return null;
  // Count only non-intercalary days so festival days don't shift the week.
  let count = 0;
  const yearDays = cal.months.reduce((s, m) => s + (m.intercalary ? 0 : Math.max(1, m.days)), 0);
  count += d.year * yearDays;
  for (let i = 0; i < d.month; i++) if (!cal.months[i].intercalary) count += Math.max(1, cal.months[i].days);
  count += d.day - 1;
  const n = cal.weekdays.length;
  return cal.weekdays[(((count + cal.epochWeekday) % n) + n) % n];
}

export function clampDate(cal: CalendarConfig, d: GameDate): GameDate {
  const month = Math.min(Math.max(d.month, 0), Math.max(cal.months.length - 1, 0));
  const max = Math.max(1, cal.months[month]?.days ?? 1);
  return { year: d.year, month, day: Math.min(Math.max(d.day, 1), max) };
}
