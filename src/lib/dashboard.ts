import { tehranDateKey } from "./format";
import { addDays, busyMinutes } from "./schedule";

/** The teacher's Saturday–Friday week: sessions and teaching minutes per day, and in total. */
export function weekLoad(
  spans: { startsAt: Date; endsAt: Date }[],
  weekStart: string,
): { days: { key: string; sessions: number }[]; sessions: number; minutes: number } {
  const days = Array.from({ length: 7 }, (_, i) => {
    const key = addDays(weekStart, i);
    return { key, sessions: spans.filter((s) => tehranDateKey(s.startsAt) === key).length };
  });
  const inWeek = spans.filter((s) => days.some((d) => d.key === tehranDateKey(s.startsAt)));
  return { days, sessions: inWeek.length, minutes: busyMinutes(inWeek) };
}

/**
 * Income over the given months (oldest first, the current one last), and the change of the
 * current month against the one before: null when the month before had no income.
 */
export function incomeTrend(
  byMonth: Map<string, number>,
  months: { key: string }[],
): { amounts: number[]; current: number; change: number | null } {
  const amounts = months.map((m) => byMonth.get(m.key) ?? 0);
  const current = amounts.at(-1) ?? 0;
  const previous = amounts.at(-2) ?? 0;
  return { amounts, current, change: previous ? (current - previous) / previous : null };
}
