import { getLocale, getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { formatDate, formatTime, formatToman, tehranDateKey } from "@/lib/format";
import { classTitle } from "@/lib/names";
import type { ClassCard } from "@/server/classes/classes";
import type { ClassInsight } from "@/server/classes/stats";
import { ClassBrowser, type ClassRow } from "./class-browser";
import type { ClassFilter } from "./class-filters";
import type { Candidate } from "./learner-picker-items";
import { scheduleText } from "./schedule-text";

export { classFilters, type ClassFilter } from "./class-filters";

/**
 * Builds one compact row per class (labels formatted here, raw values kept for sorting) and hands
 * them to the browser, which searches, filters and sorts on the device.
 */
export async function ClassList({
  cards,
  filter,
  people,
  insights,
  now,
}: {
  cards: ClassCard[];
  filter: ClassFilter;
  /** The teacher's learners, so a class can be found by a learner's name. */
  people: Candidate[];
  /** Per running class; finished and archived classes have none. */
  insights: Record<string, ClassInsight>;
  now: Date;
}) {
  const [t, locale] = await Promise.all([
    getTranslations("Admin.classes"),
    getLocale() as Promise<Locale>,
  ]);
  const days = t.raw("weekdaysShort") as string[];
  const today = tehranDateKey(now);
  const byId = new Map(people.map((p) => [p.id, p]));
  const percent = new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en", { style: "percent" });

  const rows: ClassRow[] = cards.map((c) => {
    const x = insights[c.id];
    const next = x?.next ?? null;
    const isToday = !!next && tehranDateKey(next) === today;
    const names = c.learnerIds.flatMap((id) => {
      const p = byId.get(id);
      return p ? [p.fullNameFa, p.fullNameEn ?? ""] : [];
    });
    return {
      id: c.id,
      title: classTitle(c, locale),
      level: c.level,
      type: c.type,
      state: c.state,
      schedule: scheduleText(c.slots, days, t("and"), locale),
      search: [c.nameFa, c.nameEn ?? "", ...names].join(" ").toLowerCase(),
      next: next?.getTime() ?? null,
      nextLabel: next
        ? isToday
          ? t("card.today", { time: formatTime(next, locale) })
          : `${formatDate(next, locale, { year: false })} · ${formatTime(next, locale)}`
        : null,
      isToday,
      held: x?.sessions.held ?? 0,
      total: x?.sessions.total ?? 0,
      taken: c.taken,
      capacity: c.capacity,
      attendance: x?.attendance ?? null,
      attendanceLabel: x?.attendance == null ? null : percent.format(x.attendance),
      owed: x?.owed ?? 0,
      owedLabel: x?.owed ? formatToman(x.owed, locale) : null,
      toMark: x?.toMark ?? 0,
      toReview: x?.toReview ?? 0,
    };
  });

  return <ClassBrowser rows={rows} initialFilter={filter} hasClasses={cards.length > 0} />;
}
