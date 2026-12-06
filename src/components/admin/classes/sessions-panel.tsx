"use client";

import {
  CalendarPlus,
  CheckCircle,
  Clock,
  ListChecks,
  NotePencil,
  PresentationChart,
  VideoCamera,
  XCircle,
} from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { JoinLink } from "@/components/classroom/join-link";
import { iconButtonClass } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { formatDate, formatNumber, formatTime } from "@/lib/format";
import { learnerNames } from "@/lib/names";
import { phaseAt, teacherRoomOpen, type SessionPhase } from "@/lib/session-phase";
import type { SessionRow } from "@/server/classes/sessions";
import { useSessionActions } from "./session-actions";

type Person = { id: string; fullNameFa: string; fullNameEn: string | null };

const phaseTone: Record<SessionPhase, string> = {
  upcoming: "bg-mist text-brand",
  live: "bg-ocean text-white",
  ended: "bg-[#fcefd3] text-[#8a520e]",
  held: "bg-[#ddf5e8] text-[#14613a]",
  cancelled: "bg-[#edf0f3] text-[#4a5866]",
};

const numberTone: Record<SessionPhase, string> = {
  upcoming: "bg-mist text-brand",
  live: "bg-ocean text-white",
  ended: "bg-cinnamon text-navy",
  held: "bg-brand text-white",
  cancelled: "bg-[#edf0f3] text-body/60 line-through",
};

/**
 * The class's sessions in three groups: what needs Mona (attendance, homework for the last held
 * session), what is coming, and what is past. Each row shows its actions as buttons, the main
 * one for its state first.
 */
export function SessionsPanel({
  classId,
  sessions,
  learners,
}: {
  classId: string;
  sessions: SessionRow[];
  learners: Person[];
}) {
  const t = useTranslations("Admin.classes");
  const locale = useLocale() as Locale;
  const n = (v: number) => formatNumber(v, locale);
  const { now } = useSessionActions();
  const [showAll, setShowAll] = useState(false);

  const phase = (s: SessionRow) => phaseAt(s, now);
  const replaced = new Set(
    sessions.filter((s) => s.phase !== "cancelled").map((s) => s.replacesNumber),
  );
  const lastHeld = sessions.findLast((s) => s.phase === "held");
  const homeworkDue = lastHeld && lastHeld.homework === 0 ? lastHeld : null;
  const todo = sessions.filter((s) => phase(s) === "ended" || s === homeworkDue);
  const upcoming = sessions.filter((s) => phase(s) === "upcoming" || phase(s) === "live");
  const past = sessions
    .filter((s) => (s.phase === "held" || s.phase === "cancelled") && s !== homeworkDue)
    .reverse();
  const groups = [
    { key: "todo", title: t("detail.groupTodo"), rows: todo },
    {
      key: "upcoming",
      title: t("detail.groupUpcoming"),
      rows: showAll ? upcoming : upcoming.slice(0, 3),
    },
    { key: "past", title: t("detail.groupPast"), rows: showAll ? past : past.slice(0, 3) },
  ].filter((g) => g.rows.length > 0);
  const shown = groups.reduce((sum, g) => sum + g.rows.length, 0);

  if (sessions.length === 0) return <p>{t("detail.noSessions")}</p>;

  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <section
          key={g.key}
          aria-labelledby={`sessions-${g.key}`}
          className="overflow-hidden rounded-card border border-hairline bg-white"
        >
          <h2
            id={`sessions-${g.key}`}
            className="border-b border-mist bg-surface/60 px-5 py-2 font-sans text-sm font-extrabold normal-case tracking-normal text-body"
          >
            {g.title}
          </h2>
          <ol className="divide-y divide-mist">
            {g.rows.map((s) => (
              <Row
                key={s.id}
                classId={classId}
                session={s}
                phase={phase(s)}
                roomOpen={teacherRoomOpen(s, now)}
                replaced={s.number !== null && replaced.has(s.number)}
                note={noteFor(s)}
              />
            ))}
          </ol>
        </section>
      ))}
      {sessions.length > shown || showAll ? (
        <button
          type="button"
          onClick={() => setShowAll(!showAll)}
          className="mx-auto block min-h-11 rounded-pill px-4 text-sm font-bold text-brand hover:bg-white"
        >
          {showAll ? t("detail.showLess") : t("detail.showAll", { count: n(sessions.length) })}
        </button>
      ) : null}
    </div>
  );

  function noteFor(s: SessionRow): string {
    const nameOf = (p: Person) => learnerNames(p, locale).primary;
    const parts: string[] = [];
    if (s.kind === "makeup")
      parts.push(
        s.replacesNumber ? t("detail.replaces", { n: n(s.replacesNumber) }) : t("detail.makeup"),
      );
    if (s.participants && s.participants.length !== learners.length)
      parts.push(
        t("detail.makeupFor", {
          names: s.participants.map(nameOf).join(locale === "fa" ? "، " : ", "),
        }),
      );
    if (s.phase === "cancelled")
      parts.push(
        s.cancelReason
          ? t("detail.cancelledReason", { reason: s.cancelReason })
          : t("detail.cancelledNote"),
      );
    if (s.counts)
      parts.push(
        t("detail.summary", {
          present: n(s.counts.present),
          absent: n(s.counts.absent),
          excused: n(s.counts.excused),
        }),
      );
    return parts.join(" · ");
  }
}

const icon = {
  main: iconButtonClass("main"),
  todo: iconButtonClass("todo"),
  normal: iconButtonClass(),
  danger: iconButtonClass("danger"),
};

function Row({
  classId,
  session: s,
  phase,
  roomOpen,
  replaced,
  note,
}: {
  classId: string;
  session: SessionRow;
  phase: SessionPhase;
  roomOpen: boolean;
  replaced: boolean;
  note: string;
}) {
  const t = useTranslations("Admin.classes");
  const locale = useLocale() as Locale;
  const n = (v: number) => formatNumber(v, locale);
  const { markHeld, move, cancel } = useSessionActions();
  const title = s.number ? t("detail.sessionTitle", { n: n(s.number) }) : t("detail.makeup");
  const afterClass = `/admin/sessions/${s.id}`;
  const replace = `/admin/classes/${classId}/makeup?replaces=${s.id}`;
  const time = `${formatTime(s.startsAt, locale)}–${formatTime(s.endsAt, locale)}`;
  const label = (text: string) => <span className="sr-only">{text}</span>;

  const enter = (className: string, text: string) => (
    <JoinLink
      href={`/admin/classroom/${s.id}`}
      role="teacher"
      startsAt={s.startsAt}
      endsAt={s.endsAt}
      open={roomOpen}
      className={className}
      title={text}
    >
      <VideoCamera aria-hidden size={22} weight="fill" />
      {label(text)}
    </JoinLink>
  );
  const board = (className: string) => (
    <Link href={`/admin/board/${s.id}`} className={className} title={t("detail.board")}>
      <PresentationChart aria-hidden size={22} />
      {label(t("detail.board"))}
    </Link>
  );
  const attendance = (className: string, text: string) => (
    <button type="button" onClick={() => markHeld(s)} className={className} title={text}>
      <CheckCircle aria-hidden size={22} weight="bold" />
      {label(text)}
    </button>
  );

  let actions: ReactNode = null;
  if (phase === "upcoming")
    actions = (
      <>
        {roomOpen && enter(icon.main, t("detail.enter"))}
        {board(icon.normal)}
        <button
          type="button"
          onClick={() => move(s)}
          aria-label={t("detail.moveSession", { title })}
          title={t("detail.move")}
          className={icon.normal}
        >
          <Clock aria-hidden size={22} />
        </button>
        <button
          type="button"
          onClick={() => cancel(s)}
          aria-label={t("detail.cancelSessionLabel", { title })}
          title={t("detail.cancelSession")}
          className={icon.danger}
        >
          <XCircle aria-hidden size={22} />
        </button>
      </>
    );
  else if (phase === "live")
    actions = (
      <>
        {enter(icon.main, t("detail.enter"))}
        {attendance(icon.normal, t("detail.sessionFinished"))}
        {board(icon.normal)}
      </>
    );
  else if (phase === "ended")
    actions = (
      <>
        {attendance(icon.todo, t("detail.markHeld"))}
        {roomOpen && enter(icon.normal, t("detail.backToRoom"))}
        {board(icon.normal)}
      </>
    );
  else if (phase === "held") {
    const homework = s.homework
      ? t("detail.homeworkCount", { count: s.homework })
      : t("detail.giveHomework");
    actions = (
      <>
        <Link
          href={`${afterClass}?step=homework`}
          className={s.homework ? icon.normal : icon.main}
          title={homework}
        >
          <NotePencil aria-hidden size={22} />
          {label(homework)}
          {s.homework > 0 && (
            <span
              aria-hidden
              className="absolute -end-1 -top-1 grid min-w-5 place-items-center rounded-pill bg-brand px-1 text-xs font-bold text-white"
            >
              {n(s.homework)}
            </span>
          )}
        </Link>
        <Link href={afterClass} className={icon.normal} title={t("detail.afterClass")}>
          <ListChecks aria-hidden size={22} />
          {label(t("detail.afterClass"))}
        </Link>
        {board(icon.normal)}
      </>
    );
  } else if (!replaced)
    actions = (
      <Link href={replace} className={icon.normal} title={t("detail.replace")}>
        <CalendarPlus aria-hidden size={22} />
        {label(t("detail.replace"))}
      </Link>
    );

  return (
    <li className="flex items-center gap-3 px-4 py-3 sm:px-5">
      <span
        className={`grid size-9 shrink-0 place-items-center rounded-xl font-extrabold ${numberTone[phase]}`}
      >
        {s.number ? n(s.number) : "+"}
      </span>
      <div className="min-w-0 flex-1 leading-snug">
        <p className="font-bold text-ocean">{formatDate(s.startsAt, locale, { year: false })}</p>
        <p className="flex flex-wrap items-center gap-x-2 text-sm">
          <span className="font-bold text-ocean/80">{time}</span>
          <span className={`rounded-pill px-2 text-xs font-bold ${phaseTone[phase]}`}>
            {t(`detail.phase.${phase}`)}
          </span>
        </p>
        {note && <p className="text-sm">{note}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
    </li>
  );
}
