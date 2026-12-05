export function toDateString(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseDate(str: string): Date {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function getWeekStart(date: Date): string {
  const d = new Date(date);
  d.setDate(d.getDate() - d.getDay());
  return toDateString(d);
}

export function getWeekEnd(weekStart: string): string {
  const d = parseDate(weekStart);
  d.setDate(d.getDate() + 6);
  return toDateString(d);
}

export function shiftWeek(weekStart: string, weeks: number): string {
  const d = parseDate(weekStart);
  d.setDate(d.getDate() + weeks * 7);
  return toDateString(d);
}

export function formatShortDate(dateStr: string): string {
  const d = parseDate(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatWeekRange(weekStart: string): string {
  const end = getWeekEnd(weekStart);
  return `${formatShortDate(weekStart)} \u2013 ${formatShortDate(end)}`;
}

// "Jan 25 – 31", or "Dec 28 – Jan 3" when the week crosses a month.
export function formatWeekRangeShort(weekStart: string): string {
  const start = parseDate(weekStart);
  const end = parseDate(getWeekEnd(weekStart));
  const endLabel = start.getMonth() === end.getMonth() ? String(end.getDate()) : formatShortDate(getWeekEnd(weekStart));
  return `${formatShortDate(weekStart)} \u2013 ${endLabel}`;
}

// "November" (or "November 2025" outside the current year): the month a week is filed under on History.
export function formatMonthName(weekStart: string): string {
  const date = parseDate(weekStart);
  const isThisYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString('en-US', isThisYear ? { month: 'long' } : { month: 'long', year: 'numeric' });
}

// Day of the month as a number string, e.g. "29".
export function formatDayOfMonth(dateStr: string): string {
  return String(parseDate(dateStr).getDate());
}

export function getDayName(dateStr: string): string {
  const d = parseDate(dateStr);
  return d.toLocaleDateString('en-US', { weekday: 'long' });
}

export function getWeekDates(weekStart: string): string[] {
  const dates: string[] = [];
  const d = parseDate(weekStart);
  for (let i = 0; i < 7; i++) {
    dates.push(toDateString(d));
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

export function isCurrentOrFutureWeek(weekStart: string): boolean {
  const currentWeekStart = getWeekStart(new Date());
  return weekStart >= currentWeekStart;
}

export function getTodayString(): string {
  return toDateString(new Date());
}

// "2026-12" from "2026-12-05".
export function getMonthKey(dateStr: string): string {
  return dateStr.slice(0, 7);
}

function parseMonthKey(monthKey: string): Date {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, month - 1, 1);
}

// "Jul" from "2026-07".
export function formatMonthShort(monthKey: string): string {
  return parseMonthKey(monthKey).toLocaleDateString('en-US', { month: 'short' });
}

// "November" from "2026-11" within `today`'s year, "November 2025" otherwise (`today` is YYYY-MM-DD).
export function formatMonthLong(monthKey: string, today: string): string {
  const date = parseMonthKey(monthKey);
  const isThisYear = date.getFullYear() === parseDate(today).getFullYear();
  return date.toLocaleDateString('en-US', isThisYear ? { month: 'long' } : { month: 'long', year: 'numeric' });
}

// "Fri, Dec 5" from "2026-12-05".
export function formatDateMedium(dateStr: string): string {
  return parseDate(dateStr).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
