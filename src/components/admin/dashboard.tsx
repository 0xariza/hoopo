import {
  ArrowUpRight,
  Armchair,
  CalendarCheck,
  CaretRight,
  CheckCircle,
  ClipboardText,
  Clock,
  HandCoins,
  Notebook,
  PencilSimpleLine,
  Phone,
  Plus,
  Receipt,
  TrendUp,
  UserCheck,
  Users,
  VideoCamera,
  Warning,
  WarningCircle,
} from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import { getLocale, getTranslations } from "next-intl/server";
import { Fragment, type ReactNode } from "react";
import { JoinLink } from "@/components/classroom/join-link";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { weekLoad, incomeTrend } from "@/lib/dashboard";
import {
  formatCompact,
  formatDate,
  formatJalaliMonth,
  formatNumber,
  formatTime,
  fromTehranTime,
  localDigits,
  tehranDateKey,
} from "@/lib/format";
import { classTitle, learnerNames } from "@/lib/names";
import { formatHours } from "@/lib/schedule";
import type { ClassPrep } from "@/server/classes/prep";
import type { DaySession, nextClassSession } from "@/server/classes/sessions";
import type { ClassOverview } from "@/server/classes/stats";
import type { UpcomingSlot } from "@/server/funnel/level-check";

const card = "rounded-card border border-hairline bg-white";
const cardTitle = "font-sans text-base font-black normal-case tracking-normal";
const avatarTones = ["bg-whale", "bg-[#c7b8f5]", "bg-[#f5b8a0]", "bg-[#f2d27a]"];

type NextClass = NonNullable<Awaited<ReturnType<typeof nextClassSession>>>;

/** The class on now or coming next: when, how ready it is, who comes, and the way in. */
export async function NextClassCard({
  next,
  prep,
  number,
  now,
}: {
  next: NextClass | null;
  prep: ClassPrep | null;
  /** Its place in the course ("9 of 20"); null for make-up sessions. */
  number: { at: number; of: number } | null;
  now: Date;
}) {
  const [t, tc, troom, locale] = await Promise.all([
    getTranslations("Admin.home"),
    getTranslations("Admin.classes"),
    getTranslations("Classroom"),
    getLocale() as Promise<Locale>,
  ]);
  if (!next) {
    return (
      <section
        className={`${card} flex flex-col items-start justify-center gap-4 p-6 lg:col-span-8`}
      >
        <p className="text-ocean">{t("noNext")}</p>
        <Link
          href="/admin/classes/new"
          className="inline-flex min-h-11 items-center gap-2 rounded-pill bg-ocean px-5 font-extrabold text-white hover:bg-deep"
        >
          <Plus aria-hidden size={16} weight="bold" />
          {t("newClass")}
        </Link>
      </section>
    );
  }
  const n = (v: number) => formatNumber(v, locale);
  const minutes = Math.round((next.startsAt.getTime() - now.getTime()) / 60_000);
  const sameDay = tehranDateKey(next.startsAt) === tehranDateKey(now);
  const badge =
    next.phase === "live"
      ? t("nextLive")
      : sameDay && minutes <= 120
        ? t("nextSoon", { minutes: n(minutes) })
        : t("nextLater", {
            when: `${formatDate(next.startsAt, locale, { year: false })} ${formatTime(next.startsAt, locale)}`,
          });
  const shown = next.learners.slice(0, 4);
  const extra = next.learners.length - shown.length;
  const sep = locale === "fa" ? "، " : ", ";
  const owing = prep?.owing ?? [];
  const checks: { ok: boolean; text: string }[] = prep
    ? [
        { ok: prep.board, text: prep.board ? t("prepBoard") : t("prepNoBoard") },
        ...(prep.homework
          ? [
              {
                ok: prep.homework.handedIn >= prep.homework.recipients,
                text: t("prepHomework", {
                  done: n(prep.homework.handedIn),
                  of: n(prep.homework.recipients),
                }),
              },
            ]
          : []),
        ...(owing.length
          ? [
              {
                ok: false,
                text: t("prepOwing", {
                  count: owing.length,
                  names: owing
                    .slice(0, 2)
                    .map((p) => learnerNames(p, locale).primary)
                    .join(sep),
                }),
              },
            ]
          : []),
      ]
    : [];
  const ghost =
    "inline-flex min-h-12 items-center justify-center gap-2 rounded-pill bg-white/10 px-5 font-extrabold text-white hover:bg-white/20";

  return (
    <section
      aria-labelledby="next-class"
      className="relative flex flex-col gap-5 overflow-hidden rounded-card bg-ocean p-5 text-white sm:p-7 lg:col-span-8"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -start-16 size-72 rounded-full bg-[radial-gradient(circle,rgba(226,122,63,.35),transparent_70%)]"
      />
      <div className="relative flex flex-wrap items-center justify-between gap-3">
        <span
          className={`inline-flex items-center gap-2 rounded-pill px-3 py-0.5 text-sm font-extrabold ${
            next.phase === "live" ? "bg-room-live/20 text-room-live" : "bg-sand/20 text-sand"
          }`}
        >
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${next.phase === "live" ? "bg-room-live" : "bg-sand"}`}
          />
          {badge}
        </span>
        {number && (
          <span className="text-sm text-room-muted">
            {t("sessionOf", { at: n(number.at), of: n(number.of) })}
          </span>
        )}
      </div>
      <div className="relative space-y-1">
        <h2 id="next-class" className="text-2xl leading-snug text-white sm:text-[1.875rem]">
          {classTitle(next, locale)}{" "}
          {!classTitle(next, locale).includes(next.level) && (
            <bdi dir="ltr" className="font-bold text-whale">
              {next.level}
            </bdi>
          )}
        </h2>
        <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-room-muted">
          <span className="inline-flex items-center gap-1.5">
            <Clock aria-hidden size={16} />
            {t("nextTime", {
              from: formatTime(next.startsAt, locale),
              to: formatTime(next.endsAt, locale),
            })}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Users aria-hidden size={16} />
            {next.kind === "makeup"
              ? t("makeupSub", { count: next.people })
              : t("classSub", { type: tc(`type.${next.type}`), count: next.people })}
          </span>
        </p>
      </div>
      {checks.length > 0 && (
        <ul aria-label={t("prepTitle")} className="relative flex flex-wrap gap-2">
          {checks.map((c) => (
            <li
              key={c.text}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/[.07] px-2.5 py-1 text-sm text-room-ink"
            >
              {c.ok ? (
                <CheckCircle aria-hidden size={16} weight="fill" className="text-room-live" />
              ) : (
                <WarningCircle aria-hidden size={16} weight="fill" className="text-sand" />
              )}
              {c.text}
            </li>
          ))}
        </ul>
      )}
      <div className="relative mt-auto flex flex-wrap items-center justify-between gap-4">
        {shown.length > 0 && (
          <div
            role="img"
            className="flex items-center"
            aria-label={next.learners.map((l) => learnerNames(l, locale).primary).join(sep)}
          >
            {shown.map((l, i) => (
              <span
                key={i}
                aria-hidden="true"
                className={`-ms-2.5 grid size-10 place-items-center rounded-full border-[3px] border-ocean font-extrabold text-ocean first:ms-0 ${avatarTones[i]}`}
              >
                {learnerNames(l, locale).primary.slice(0, 1)}
              </span>
            ))}
            {extra > 0 && (
              <span
                aria-hidden="true"
                className="-ms-2.5 grid size-10 place-items-center rounded-full border-[3px] border-ocean bg-room-raised text-sm font-extrabold text-white"
              >
                {t("moreLearners", { count: n(extra) })}
              </span>
            )}
          </div>
        )}
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Link
            href={`/admin/board/${next.id}`}
            aria-label={t("board")}
            className={`${ghost} max-sm:w-12 max-sm:px-0`}
          >
            <PencilSimpleLine aria-hidden size={18} />
            <span className="max-sm:sr-only">{t("board")}</span>
          </Link>
          <Link
            href={`/admin/classes/${next.classId}`}
            aria-label={t("goToClass")}
            className={`${ghost} max-sm:w-12 max-sm:px-0`}
          >
            <ArrowUpRight aria-hidden size={18} className="icon-directional" />
            <span className="max-sm:sr-only">{t("goToClass")}</span>
          </Link>
          <JoinLink
            href={`/admin/classroom/${next.id}`}
            role="teacher"
            startsAt={next.startsAt}
            endsAt={next.endsAt}
            open={next.phase === "live"}
            className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-pill bg-cinnamon px-6 font-extrabold text-white hover:bg-cinnamon-ink sm:flex-none"
          >
            <VideoCamera aria-hidden size={18} weight="fill" />
            {troom("enter")}
          </JoinLink>
        </div>
      </div>
    </section>
  );
}

const todoTones = {
  sand: "bg-[#fcefd3] text-[#8a520e]",
  teal: "bg-mist text-brand",
  cinnamon: "bg-cinnamon-soft text-cinnamon-ink",
  red: "bg-[#fde8e6] text-[#b42318]",
} as const;

/** Everything waiting for the teacher, in one list; each row opens the place to do it. */
export async function TodoList({
  toMark,
  toReview,
  receipts,
  overdue,
}: {
  /** Sessions that ended without attendance, oldest first. */
  toMark: DaySession[];
  toReview: number;
  receipts: number;
  /** Issued invoices past their due date. */
  overdue: number;
}) {
  const [t, locale] = await Promise.all([
    getTranslations("Admin.home"),
    getLocale() as Promise<Locale>,
  ]);
  const n = (v: number) => formatNumber(v, locale);
  const oldest = toMark[0];
  const rows: {
    href: string;
    icon: Icon;
    tone: keyof typeof todoTones;
    title: string;
    sub: string;
    count: number;
  }[] = [
    ...(oldest
      ? [
          {
            href: `/admin/classes/${oldest.classId}`,
            icon: ClipboardText,
            tone: "sand" as const,
            title: t("todoMark"),
            sub: t("todoMarkSub", {
              name: classTitle(oldest, locale),
              date: formatDate(oldest.startsAt, locale, { year: false }),
            }),
            count: toMark.length,
          },
        ]
      : []),
    ...(toReview
      ? [
          {
            href: "/admin/homework",
            icon: Notebook,
            tone: "teal" as const,
            title: t("todoReview"),
            sub: t("todoReviewSub"),
            count: toReview,
          },
        ]
      : []),
    ...(receipts
      ? [
          {
            href: "/admin/finance/receipts",
            icon: Receipt,
            tone: "cinnamon" as const,
            title: t("todoReceipts"),
            sub: t("todoReceiptsSub"),
            count: receipts,
          },
        ]
      : []),
    ...(overdue
      ? [
          {
            href: "/admin/finance/invoices?tab=overdue",
            icon: Warning,
            tone: "red" as const,
            title: t("todoOverdue"),
            sub: t("todoOverdueSub"),
            count: overdue,
          },
        ]
      : []),
  ];
  const total = rows.reduce((sum, r) => sum + r.count, 0);

  return (
    <section aria-labelledby="todo-title" className={`${card} p-5 lg:col-span-4`}>
      <h2 id="todo-title" className={`${cardTitle} mb-3 flex items-center gap-2`}>
        {t("todoTitle")}
        {total > 0 && (
          <span className="rounded-pill bg-cinnamon px-2 text-xs leading-5 text-white">
            {n(total)}
          </span>
        )}
      </h2>
      {rows.length === 0 ? (
        <p className="flex items-center gap-3 rounded-2xl bg-[#ddf5e8] p-4 text-[#14613a]">
          <CheckCircle aria-hidden size={24} weight="fill" className="shrink-0" />
          {t("todoClear")}
        </p>
      ) : (
        <ul className="space-y-1">
          {rows.map((r) => (
            <li key={r.href}>
              <Link
                href={r.href}
                className="flex items-center gap-3 rounded-2xl p-2.5 hover:bg-surface"
              >
                <span
                  className={`grid size-10 shrink-0 place-items-center rounded-xl ${todoTones[r.tone]}`}
                >
                  <r.icon aria-hidden size={20} />
                </span>
                <span className="min-w-0 flex-1 leading-snug">
                  <b className="block text-sm text-ocean">{r.title}</b>
                  <span className="block truncate text-xs">{r.sub}</span>
                </span>
                <span className="font-heading text-lg text-ocean">{n(r.count)}</span>
                <CaretRight aria-hidden size={16} className="icon-directional text-line" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** One number with a small picture under it; the whole tile links to where the detail is. */
function Kpi({
  href,
  icon: IconComponent,
  label,
  value,
  unit,
  children,
}: {
  href: string;
  icon: Icon;
  label: string;
  value: string;
  unit?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`${card} flex flex-col gap-1.5 p-4 transition hover:border-brand hover:shadow-sm sm:p-5`}
    >
      <span className="flex items-center gap-1.5 text-sm font-bold">
        <IconComponent aria-hidden size={16} />
        {label}
      </span>
      <span className="font-heading text-xl leading-tight text-ocean sm:text-2xl">
        {value}
        {unit && <span className="ms-1 font-sans text-xs font-bold text-body">{unit}</span>}
      </span>
      {children}
    </Link>
  );
}

/** The four numbers that say how the teaching business is going. */
export async function KpiTiles({
  week,
  attendance,
  income,
  owed,
  now,
}: {
  week: ReturnType<typeof weekLoad>;
  attendance: ClassOverview["attendance"];
  income: ReturnType<typeof incomeTrend>;
  owed: ClassOverview["owed"];
  now: Date;
}) {
  const [t, locale] = await Promise.all([
    getTranslations("Admin.home"),
    getLocale() as Promise<Locale>,
  ]);
  const n = (v: number) => formatNumber(v, locale);
  const percent = (r: number, signed = false) =>
    new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en", {
      style: "percent",
      signDisplay: signed ? "exceptZero" : "auto",
    }).format(r);
  const today = tehranDateKey(now);
  const busiest = Math.max(1, ...week.days.map((d) => d.sessions));
  const dayName = (key: string) =>
    new Intl.DateTimeFormat(locale === "fa" ? "fa-IR" : "en-GB", {
      weekday: "narrow",
      timeZone: "Asia/Tehran",
    }).format(fromTehranTime(key, "12:00"));
  const rate = attendance.rate;
  const peak = Math.max(1, ...income.amounts);
  const points = income.amounts
    .map((a, i) => {
      const x = income.amounts.length > 1 ? (i / (income.amounts.length - 1)) * 120 : 120;
      return `${x.toFixed(1)},${(36 - (a / peak) * 32).toFixed(1)}`;
    })
    .join(" ");

  return (
    <section aria-label={t("kpiLabel")} className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
      <Kpi
        href="/admin/schedule"
        icon={CalendarCheck}
        label={t("kpiWeek")}
        value={n(week.sessions)}
        unit={t("kpiWeekUnit", { hours: localDigits(formatHours(week.minutes), locale) })}
      >
        <span aria-hidden="true" className="mt-1 flex h-9 items-end gap-1.5">
          {week.days.map((d) => (
            <span
              key={d.key}
              className={`flex-1 rounded-t-md rounded-b-sm ${d.key === today ? "bg-brand" : "bg-[#cfe9e9]"}`}
              style={{ height: `${Math.max(6, (d.sessions / busiest) * 100)}%` }}
            />
          ))}
        </span>
        <span aria-hidden="true" className="flex gap-1.5 text-center text-[0.6875rem] text-line">
          {week.days.map((d) => (
            <span key={d.key} className="flex-1">
              {dayName(d.key)}
            </span>
          ))}
        </span>
      </Kpi>
      <Kpi
        href="/admin/classes"
        icon={UserCheck}
        label={t("kpiAttendance")}
        value={rate == null ? "—" : percent(rate)}
      >
        <span aria-hidden="true" className="mt-1 h-2 overflow-hidden rounded-pill bg-mist">
          <span
            className={`block h-full rounded-pill ${rate == null || rate >= 0.8 ? "bg-brand" : "bg-sand"}`}
            style={{ width: `${Math.round((rate ?? 0) * 100)}%` }}
          />
        </span>
        <span className="text-xs">
          {rate == null ? t("kpiNoMarks") : t("kpiAbsences", { count: attendance.absences })}
        </span>
      </Kpi>
      <Kpi
        href="/admin/finance"
        icon={TrendUp}
        label={t("kpiIncome", { month: formatJalaliMonth(now, locale) })}
        value={formatCompact(income.current, locale)}
        unit={t("toman")}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 120 38"
          preserveAspectRatio="none"
          className="h-9 w-full"
        >
          <polygon points={`0,38 ${points} 120,38`} className="fill-brand/15" />
          <polyline
            points={points}
            fill="none"
            className="stroke-brand"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <span className="text-xs">
          {income.change == null ? (
            t("kpiIncomeNew")
          ) : (
            <>
              <b className={income.change >= 0 ? "text-[#14613a]" : "text-[#b42318]"}>
                {percent(income.change, true)}
              </b>{" "}
              {t("kpiIncomeVs")}
            </>
          )}
        </span>
      </Kpi>
      <Kpi
        href="/admin/finance/invoices?tab=open"
        icon={HandCoins}
        label={t("kpiOwed")}
        value={owed.total ? formatCompact(owed.total, locale) : n(0)}
        unit={t("toman")}
      >
        <span className="mt-auto text-xs">
          {owed.total ? (
            <>
              {t("kpiOwedLearners", { count: owed.learners })}
              {owed.overdue > 0 && (
                <>
                  {" · "}
                  <b className="text-[#b42318]">{t("kpiOwedOverdue", { count: owed.overdue })}</b>
                </>
              )}
            </>
          ) : (
            t("kpiOwedNone")
          )}
        </span>
      </Kpi>
    </section>
  );
}

type Item = {
  key: string;
  at: Date;
  href: string;
  title: string;
  sub: string;
  badge: string;
  tone: string;
  state: "done" | "next" | "later";
  action: { href: string; icon: Icon; label: string } | null;
};

/** Today in one timeline: class sessions and booked level checks, by time, with a "now" line. */
export async function TodayTimeline({
  sessions,
  freeSessions,
  now,
}: {
  sessions: DaySession[];
  freeSessions: (UpcomingSlot & { lead: NonNullable<UpcomingSlot["lead"]> })[];
  now: Date;
}) {
  const [t, tc, levels, locale] = await Promise.all([
    getTranslations("Admin.home"),
    getTranslations("Admin.classes"),
    getTranslations("Landing.booking.levels"),
    getLocale() as Promise<Locale>,
  ]);
  const nextId = sessions.find((s) => s.phase === "upcoming" || s.phase === "live")?.id;
  const items: Item[] = [
    ...sessions.map((s): Item => {
      const [badge, tone] =
        s.phase === "live"
          ? [t("badgeLive"), "bg-ocean text-white"]
          : s.phase === "ended"
            ? [t("badgeToMark"), "bg-[#fcefd3] text-[#8a520e]"]
            : s.phase === "held"
              ? [t("badgeHeld"), "bg-[#ddf5e8] text-[#14613a]"]
              : s.phase === "cancelled"
                ? [t("badgeCancelled"), "bg-[#edf0f3] text-[#4a5866]"]
                : s.id === nextId
                  ? [t("badgeNext"), "bg-cinnamon text-white"]
                  : [tc("detail.phase.upcoming"), "bg-surface text-body"];
      return {
        key: s.id,
        at: s.startsAt,
        href: `/admin/classes/${s.classId}`,
        title: classTitle(s, locale).includes(s.level)
          ? classTitle(s, locale)
          : `${classTitle(s, locale)} · ${s.level}`,
        sub:
          s.kind === "makeup"
            ? t("makeupSub", { count: s.people })
            : t("classSub", { type: tc(`type.${s.type}`), count: s.people }),
        badge,
        tone,
        state: s.id === nextId ? "next" : s.endsAt <= now ? "done" : "later",
        action:
          s.phase === "ended"
            ? { href: `/admin/classes/${s.classId}`, icon: ClipboardText, label: t("markHeld") }
            : s.phase === "upcoming" || s.phase === "live"
              ? { href: `/admin/board/${s.id}`, icon: PencilSimpleLine, label: t("board") }
              : null,
      };
    }),
    ...freeSessions.map((f): Item => ({
      key: f.id,
      at: f.startsAt,
      href: "/admin/schedule",
      title: t("freeLine", { name: f.lead.name }),
      sub: t("freeSub", { level: levels(f.lead.levelGuess) }),
      badge: t("badgeFree"),
      tone: "bg-mist text-brand",
      state: f.startsAt <= now ? "done" : "later",
      action: null,
    })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  const nowAt = items.findIndex((i) => i.at > now);

  const dot = {
    done: "border-[#14613a] bg-[#14613a]",
    next: "border-cinnamon bg-cinnamon shadow-[0_0_0_5px_var(--color-cinnamon-soft)]",
    later: "border-line bg-white",
  };
  const nowLine = (
    <li
      key="now"
      aria-hidden="true"
      className="grid h-4 grid-cols-[2.75rem_1rem_1fr] items-center gap-2 sm:grid-cols-[3.5rem_1rem_1fr] sm:gap-3"
    >
      <span className="text-end text-[0.6875rem] font-bold text-[#b42318]" dir="ltr">
        {formatTime(now, locale)}
      </span>
      <span className="mx-auto size-2.5 rounded-full bg-[#b42318]" />
      <span className="h-0.5 bg-[#b42318]/60" />
    </li>
  );

  return (
    <section aria-labelledby="today-title" className={`${card} p-5 lg:col-span-8`}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="today-title" className={cardTitle}>
          {t("todayTitle")}
        </h2>
        <Link href="/admin/schedule" className="text-sm font-extrabold text-brand">
          {t("wholeWeek")}
        </Link>
      </div>
      {items.length === 0 ? (
        <p>{t("todayEmpty")}</p>
      ) : (
        <ol>
          {items.map((i, index) => (
            <Fragment key={i.key}>
              {index === nowAt && nowLine}
              <li className="grid grid-cols-[2.75rem_1rem_1fr] gap-2 sm:grid-cols-[3.5rem_1rem_1fr] sm:gap-3">
                <span dir="ltr" className="pt-3 text-end font-bold text-body">
                  {formatTime(i.at, locale)}
                </span>
                <span
                  aria-hidden="true"
                  className={`relative flex justify-center before:absolute before:inset-y-0 before:w-0.5 before:bg-hairline ${index === 0 ? "before:top-5" : ""} ${index === items.length - 1 ? "before:bottom-[calc(100%-1.25rem)]" : ""}`}
                >
                  <span className={`relative mt-4 size-3 rounded-full border-2 ${dot[i.state]}`} />
                </span>
                <div
                  className={`my-0.5 flex items-center gap-2 rounded-2xl p-2 sm:gap-3 sm:p-2.5 ${
                    i.state === "next" ? "bg-cinnamon-soft outline outline-1 outline-[#f6cfb5]" : ""
                  }`}
                >
                  <Link href={i.href} className="min-w-0 flex-1 leading-normal hover:underline">
                    <b className="block truncate text-sm text-ocean">{i.title}</b>
                    <span className="block truncate text-xs">{i.sub}</span>
                  </Link>
                  <span
                    className={`shrink-0 rounded-pill px-2.5 py-0.5 text-xs font-extrabold ${i.tone}`}
                  >
                    {i.badge}
                  </span>
                  {i.action && (
                    <Link
                      href={i.action.href}
                      aria-label={i.action.label}
                      title={i.action.label}
                      className="grid size-10 shrink-0 place-items-center rounded-full bg-surface text-brand hover:bg-mist"
                    >
                      <i.action.icon aria-hidden size={18} />
                    </Link>
                  )}
                </div>
              </li>
            </Fragment>
          ))}
          {nowAt === -1 && nowLine}
        </ol>
      )}
    </section>
  );
}

/** Level checks visitors booked, soonest first, with a call button. */
export async function BookedLevelChecks({
  booked,
  freeSeats,
  now,
}: {
  booked: (UpcomingSlot & { lead: NonNullable<UpcomingSlot["lead"]> })[];
  freeSeats: number;
  now: Date;
}) {
  const [t, levels, locale] = await Promise.all([
    getTranslations("Admin.home"),
    getTranslations("Landing.booking.levels"),
    getLocale() as Promise<Locale>,
  ]);
  return (
    <section aria-labelledby="booked-title" className={`${card} p-5`}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 id="booked-title" className={cardTitle}>
          {t("bookedTitle")}
        </h2>
        <Link href="/admin/schedule" className="text-sm font-extrabold text-brand">
          {t("manage")}
        </Link>
      </div>
      {booked.length === 0 ? (
        <p className="py-2 text-sm">{t("bookedEmpty")}</p>
      ) : (
        <ul className="divide-y divide-hairline">
          {booked.slice(0, 5).map(({ id, startsAt, lead }) => {
            const isToday = tehranDateKey(startsAt) === tehranDateKey(now);
            return (
              <li key={id} className="flex items-center gap-3 py-2.5">
                <span
                  aria-hidden="true"
                  className="grid size-10 shrink-0 place-items-center rounded-full bg-mist font-black text-brand"
                >
                  {lead.name.slice(0, 1)}
                </span>
                <span className="min-w-0 flex-1 leading-normal">
                  <b className="block truncate text-sm text-ocean">{lead.name}</b>
                  <span className="text-xs">
                    {formatDate(startsAt, locale, { year: false })} · {formatTime(startsAt, locale)}{" "}
                    · {levels(lead.levelGuess)}
                  </span>
                </span>
                <a
                  href={`tel:${lead.phone}`}
                  aria-label={t("call", { name: lead.name })}
                  className={`grid size-11 shrink-0 place-items-center rounded-full ${
                    isToday
                      ? "bg-brand text-white hover:bg-ocean"
                      : "bg-mist text-brand hover:bg-whale/40"
                  }`}
                >
                  <Phone aria-hidden size={18} weight={isToday ? "fill" : "regular"} />
                </a>
              </li>
            );
          })}
        </ul>
      )}
      {freeSeats > 0 && (
        <p className="mt-2 flex items-center gap-2 text-xs">
          <Armchair aria-hidden size={16} />
          {t("freeSeats", { count: freeSeats })}
        </p>
      )}
      <Link
        href="/admin/schedule"
        className="mt-3 flex min-h-11 items-center justify-center gap-2 rounded-2xl border-[1.5px] border-dashed border-hairline font-extrabold text-brand hover:border-brand"
      >
        <Plus aria-hidden size={16} weight="bold" />
        {t("addFreeTime")}
      </Link>
    </section>
  );
}
