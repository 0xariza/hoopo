"use client";

import {
  CalendarPlus,
  CheckCircle,
  Clock,
  NotePencil,
  PresentationChart,
  VideoCamera,
  XCircle,
} from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { JoinLink } from "@/components/classroom/join-link";
import { ActionMenu, MenuSeparator, MenuText, menuItemClass } from "@/components/ui/action-menu";
import { buttonClass } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { formatNumber } from "@/lib/format";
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

const rowButton = buttonClass("ghost", "min-h-10 px-4 text-sm");

/**
 * The class's sessions in three groups: what needs Mona (attendance, homework for the last held
 * session), what is coming, and what is past. Each row shows the one action that fits its state;
 * the rest are in its "⋮" menu.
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
  const tc = useTranslations("Classroom");
  const locale = useLocale() as Locale;
  const n = (v: number) => formatNumber(v, locale);
  const { when, markHeld, move, cancel } = useSessionActions();
  const title = s.number ? t("detail.sessionTitle", { n: n(s.number) }) : t("detail.makeup");
  const room = `/admin/classroom/${s.id}`;
  const board = `/admin/board/${s.id}`;
  const afterClass = `/admin/sessions/${s.id}`;
  const homeworkLabel = s.homework
    ? t("detail.homeworkCount", { count: s.homework })
    : t("detail.giveHomework");
  const canReplace = phase === "cancelled" && !replaced;

  const enter = (className: string, children: ReactNode) => (
    <JoinLink
      href={room}
      role="teacher"
      startsAt={s.startsAt}
      endsAt={s.endsAt}
      open={roomOpen}
      className={className}
    >
      {children}
    </JoinLink>
  );

  let primary: ReactNode = null;
  if ((phase === "upcoming" || phase === "live") && roomOpen)
    primary = enter(
      rowButton,
      <>
        <VideoCamera aria-hidden size={18} weight="fill" />
        {t("detail.enter")}
      </>,
    );
  else if (phase === "upcoming")
    primary = (
      <Link href={board} className={rowButton}>
        {t("detail.board")}
      </Link>
    );
  else if (phase === "ended")
    primary = (
      <button
        type="button"
        onClick={() => markHeld(s)}
        className={buttonClass(
          "ghost",
          "min-h-10 shrink-0 border-cinnamon-ink px-4 text-sm text-cinnamon-ink hover:bg-cinnamon-soft",
        )}
      >
        {t("detail.markHeld")}
      </button>
    );
  else if (phase === "held")
    primary = (
      <Link href={`${afterClass}?step=homework`} className={rowButton}>
        {homeworkLabel}
      </Link>
    );
  else if (canReplace)
    primary = (
      <Link href={`/admin/classes/${classId}/makeup?replaces=${s.id}`} className={rowButton}>
        {t("detail.replace")}
      </Link>
    );

  const menuTitle = `${title} · ${when(s)}`;
  const item = menuItemClass();

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:flex-nowrap sm:px-5">
      <span
        className={`grid size-9 shrink-0 place-items-center rounded-xl font-extrabold ${numberTone[phase]}`}
      >
        {s.number ? n(s.number) : "+"}
      </span>
      <div className="min-w-0 flex-1 leading-snug">
        <p className="font-bold text-ocean">{when(s)}</p>
        <p className="flex flex-wrap items-center gap-x-2 text-sm">
          <span className={`rounded-pill px-2 text-xs font-bold ${phaseTone[phase]}`}>
            {t(`detail.phase.${phase}`)}
          </span>
          {note}
        </p>
      </div>
      {primary && (
        <div className="order-last basis-full ps-12 sm:order-none sm:basis-auto sm:ps-0">
          {primary}
        </div>
      )}
      {(phase !== "cancelled" || canReplace) && (
        <ActionMenu label={t("detail.sessionActions", { title })} title={menuTitle}>
          {(close) => (
            <>
              {(phase === "upcoming" || phase === "live" || phase === "ended") &&
                (roomOpen ? (
                  <li>
                    {enter(
                      item,
                      <>
                        <VideoCamera aria-hidden size={22} className="text-brand" />
                        <MenuText
                          label={phase === "ended" ? t("detail.backToRoom") : tc("enter")}
                          hint={phase === "ended" ? t("detail.backToRoomHint") : undefined}
                        />
                      </>,
                    )}
                  </li>
                ) : phase === "upcoming" ? (
                  <li>
                    <button type="button" disabled className={item}>
                      <VideoCamera aria-hidden size={22} className="text-brand" />
                      <MenuText label={tc("enter")} hint={t("detail.enterHint")} />
                    </button>
                  </li>
                ) : null)}
              {(phase === "live" || phase === "ended") && (
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      markHeld(s);
                    }}
                    className={item}
                  >
                    <CheckCircle aria-hidden size={22} className="text-brand" />
                    <MenuText
                      label={phase === "live" ? t("detail.sessionFinished") : t("detail.markHeld")}
                      hint={t("detail.markHeldHint")}
                    />
                  </button>
                </li>
              )}
              {phase === "held" && (
                <>
                  <li>
                    <Link href={`${afterClass}?step=homework`} className={item}>
                      <NotePencil aria-hidden size={22} className="text-brand" />
                      <MenuText label={homeworkLabel} hint={t("detail.homeworkHint")} />
                    </Link>
                  </li>
                  <li>
                    <Link href={afterClass} className={item}>
                      <CheckCircle aria-hidden size={22} className="text-brand" />
                      <MenuText label={t("detail.afterClass")} hint={t("detail.afterClassHint")} />
                    </Link>
                  </li>
                </>
              )}
              {phase !== "cancelled" && (
                <li>
                  <Link href={board} className={item}>
                    <PresentationChart aria-hidden size={22} className="text-brand" />
                    <MenuText
                      label={t("detail.board")}
                      hint={
                        phase === "upcoming"
                          ? t("detail.boardHintPrepare")
                          : phase === "held"
                            ? t("detail.boardHintReview")
                            : undefined
                      }
                    />
                  </Link>
                </li>
              )}
              {phase === "upcoming" && (
                <>
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        move(s);
                      }}
                      className={item}
                    >
                      <Clock aria-hidden size={22} className="text-brand" />
                      <MenuText label={t("detail.move")} />
                    </button>
                  </li>
                  <MenuSeparator />
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        cancel(s);
                      }}
                      className={menuItemClass("danger")}
                    >
                      <XCircle aria-hidden size={22} />
                      <MenuText label={t("detail.cancelSession")} hint={t("detail.cancelHint")} />
                    </button>
                  </li>
                </>
              )}
              {canReplace && (
                <li>
                  <Link href={`/admin/classes/${classId}/makeup?replaces=${s.id}`} className={item}>
                    <CalendarPlus aria-hidden size={22} className="text-brand" />
                    <MenuText label={t("detail.replace")} hint={t("detail.replaceHint")} />
                  </Link>
                </li>
              )}
            </>
          )}
        </ActionMenu>
      )}
    </li>
  );
}
