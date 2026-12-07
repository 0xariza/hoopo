import { CalendarPlus, Plus } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import {
  BookedLevelChecks,
  KpiTiles,
  NextClassCard,
  TodayTimeline,
  TodoList,
} from "@/components/admin/dashboard";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { incomeTrend, weekLoad } from "@/lib/dashboard";
import {
  formatDate,
  fromTehranTime,
  recentJalaliMonths,
  tehranClock,
  tehranDateKey,
} from "@/lib/format";
import { addDays, weekStartOf } from "@/lib/schedule";
import { requireTeacher } from "@/server/auth/current";
import { incomeByMonth, listPayments, pendingReceiptCount } from "@/server/billing/reports";
import { listClasses } from "@/server/classes/classes";
import { classPrep } from "@/server/classes/prep";
import { awaitingConfirmation, nextClassSession, sessionsBetween } from "@/server/classes/sessions";
import { classOverview } from "@/server/classes/stats";
import { listUpcomingSlots } from "@/server/funnel/level-check";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Admin");
  return { title: t("title") };
}

export default function AdminHome() {
  return (
    <Suspense
      fallback={<div aria-hidden="true" className="h-64 animate-pulse rounded-card bg-mist" />}
    >
      <Dashboard />
    </Suspense>
  );
}

/** "morning" / "afternoon" / "evening" for the greeting, by the hour in Tehran. */
function partOfDay(now: Date) {
  const hour = Number(tehranClock(now).slice(0, 2));
  return hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 18 ? "afternoon" : "evening";
}

/** Reads the session and today's data, so it streams in per request. */
async function Dashboard() {
  const admin = await requireTeacher();
  const [t, locale] = await Promise.all([
    getTranslations("Admin.home"),
    getLocale() as Promise<Locale>,
  ]);
  const now = new Date();
  const teacherId = admin.teacherId;
  const weekStart = weekStartOf(tehranDateKey(now));
  const [slots, weekSessions, pending, next, cards, receipts, payments] = await Promise.all([
    listUpcomingSlots(teacherId, now),
    sessionsBetween(
      teacherId,
      fromTehranTime(weekStart, "00:00"),
      fromTehranTime(addDays(weekStart, 7), "00:00"),
      now,
    ),
    awaitingConfirmation(teacherId, now),
    nextClassSession(teacherId, now),
    listClasses(teacherId),
    pendingReceiptCount(teacherId),
    listPayments(teacherId),
  ]);
  const [stats, prep] = await Promise.all([
    classOverview(teacherId, cards, now),
    next ? classPrep(teacherId, next, now) : null,
  ]);

  const today = tehranDateKey(now);
  const classesToday = weekSessions.filter((s) => tehranDateKey(s.startsAt) === today);
  const booked = slots.flatMap(({ lead, ...slot }) => (lead ? [{ ...slot, lead }] : []));
  const levelChecksToday = booked.filter((s) => tehranDateKey(s.startsAt) === today);
  const running = classesToday.filter((s) => s.phase !== "cancelled");
  const todo = pending.length + stats.todo.toReview + receipts + stats.owed.overdue;
  const parts = [
    running.length ? t("listClasses", { count: running.length }) : null,
    levelChecksToday.length ? t("listFree", { count: levelChecksToday.length }) : null,
  ].filter(Boolean);
  const insight = next && next.kind === "class" ? stats.byClass[next.classId] : undefined;

  return (
    <div className="space-y-5 sm:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-bold text-brand">{formatDate(now, locale, { year: false })}</p>
          <h1 className="font-sans text-xl font-black normal-case tracking-normal sm:text-2xl">
            {t(`greeting.${partOfDay(now)}`, { name: admin.displayName })}
          </h1>
          <p className="mt-0.5">
            {parts.length ? t("summaryToday", { list: parts.join(t("and")) }) : t("summaryNothing")}
            {todo > 0 && ` ${t("summaryTodo", { count: todo })}`}
          </p>
        </div>
        <div className="hidden gap-2 sm:flex">
          <Link
            href="/admin/schedule"
            className="inline-flex min-h-11 items-center gap-2 rounded-pill border border-hairline bg-white px-4.5 font-extrabold text-ocean hover:border-brand"
          >
            <CalendarPlus aria-hidden size={18} />
            {t("addFreeTime")}
          </Link>
          <Link
            href="/admin/classes/new"
            className="inline-flex min-h-11 items-center gap-2 rounded-pill bg-ocean px-4.5 font-extrabold text-white hover:bg-deep"
          >
            <Plus aria-hidden size={16} weight="bold" />
            {t("newClass")}
          </Link>
        </div>
      </header>

      <div className="grid gap-4 sm:gap-5 lg:grid-cols-12">
        <NextClassCard
          next={next}
          prep={prep}
          number={
            insight
              ? {
                  at: Math.min(insight.sessions.held + 1, insight.sessions.total),
                  of: insight.sessions.total,
                }
              : null
          }
          now={now}
        />
        <TodoList
          toMark={pending}
          toReview={stats.todo.toReview}
          receipts={receipts}
          overdue={stats.owed.overdue}
        />
        <div className="max-lg:order-1 lg:col-span-12">
          <KpiTiles
            week={weekLoad(
              weekSessions.filter((s) => s.phase !== "cancelled"),
              weekStart,
            )}
            attendance={stats.attendance}
            income={incomeTrend(incomeByMonth(payments), recentJalaliMonths(now, 6))}
            owed={stats.owed}
            now={now}
          />
        </div>
        <TodayTimeline sessions={classesToday} freeSessions={levelChecksToday} now={now} />
        <div className="max-lg:order-2 lg:col-span-4">
          <BookedLevelChecks booked={booked} freeSeats={stats.freeSeats} now={now} />
        </div>
      </div>
    </div>
  );
}
