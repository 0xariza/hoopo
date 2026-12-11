import { jalaliMonthKey } from "./format";

type Cancel = { id: string; startsAt: Date; status: string; cancelledBy: string | null };

/**
 * A private class's learner gets one free cancel per Jalali month: the earliest session of that
 * month they cancelled. Pass every session of the class (any order); returns the free ones' ids.
 */
export function freeLearnerCancels(rows: Cancel[]): Set<string> {
  const first = new Map<string, Cancel>();
  for (const s of rows) {
    if (s.status !== "cancelled" || s.cancelledBy !== "learner") continue;
    const month = jalaliMonthKey(s.startsAt);
    const seen = first.get(month);
    if (!seen || s.startsAt < seen.startsAt) first.set(month, s);
  }
  return new Set([...first.values()].map((s) => s.id));
}
