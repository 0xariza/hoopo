"use client";

import { CheckCircle, NotePencil, PresentationChart, VideoCamera } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { JoinLink } from "@/components/classroom/join-link";
import { buttonClass } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { formatNumber } from "@/lib/format";
import { nextStep, phaseAt } from "@/lib/session-phase";
import type { SessionRow } from "@/server/classes/sessions";
import { useSessionActions } from "./session-actions";

const MINUTE = 60_000;
const main = buttonClass("sand", "min-h-11 flex-1");
const second = buttonClass("ghostLight", "min-h-11 flex-1");

/**
 * The navy card at the top of the class page: the class's progress and the one thing to do now
 * (enter the room, mark attendance, give homework, prepare the next board), worked out again
 * every few seconds so it changes when a session starts or ends.
 */
export function NextStepCard({
  classId,
  sessions,
  sessionCount,
  finished,
  nextLocked,
}: {
  classId: string;
  sessions: SessionRow[];
  sessionCount: number;
  finished: boolean;
  /** While the class runs: when "Continue with next course" unlocks. */
  nextLocked: string | null;
}) {
  const t = useTranslations("Admin.classes");
  const tc = useTranslations("Classroom");
  const locale = useLocale() as Locale;
  const n = (v: number) => formatNumber(v, locale);
  const { now, when, markHeld } = useSessionActions();

  const held = sessions.filter((s) => s.phase === "held").length;
  const cancelled = sessions.filter((s) => s.phase === "cancelled").length;
  const step = nextStep(sessions, now);
  const s = step.kind !== "none" ? step.session : null;
  const phase = s ? phaseAt(s, now) : null;
  const title = s
    ? s.number
      ? t("detail.sessionTitle", { n: n(s.number) })
      : t("detail.makeup")
    : null;
  const minutes = (to: Date) => n(Math.max(1, Math.ceil((to.getTime() - now.getTime()) / MINUTE)));

  const enter = (className: string) =>
    s && (
      <JoinLink
        href={`/admin/classroom/${s.id}`}
        role="teacher"
        startsAt={s.startsAt}
        endsAt={s.endsAt}
        open
        className={className}
      >
        <VideoCamera aria-hidden size={20} weight="fill" />
        {phase === "ended" ? t("detail.backToRoom") : tc("enter")}
      </JoinLink>
    );
  const attendance = (className: string, label: string) =>
    s && (
      <button type="button" onClick={() => markHeld(s)} className={className}>
        <CheckCircle aria-hidden size={20} />
        {label}
      </button>
    );
  const boardLink = (className: string, label: string) =>
    s && (
      <Link href={`/admin/board/${s.id}`} className={className}>
        <PresentationChart aria-hidden size={20} />
        {label}
      </Link>
    );

  const nextCourse = (className: string) => (
    <Link href={`/admin/classes/new?from=${classId}`} className={className}>
      {t("detail.next")}
    </Link>
  );

  let eyebrow: ReactNode = null;
  let actions: ReactNode = null;
  if (step.kind === "room" && phase === "upcoming") {
    eyebrow = t("next.soon", { minutes: minutes(s!.startsAt) });
    actions = (
      <>
        {enter(main)}
        {boardLink(second, t("detail.board"))}
      </>
    );
  } else if (step.kind === "room" && phase === "live") {
    eyebrow = (
      <span className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="size-2.5 shrink-0 rounded-full bg-[#4ade80] shadow-[0_0_0_5px_rgba(74,222,128,.25)]"
        />
        {t("next.live", { minutes: minutes(s!.endsAt) })}
      </span>
    );
    actions = (
      <>
        {enter(main)}
        {attendance(second, t("detail.sessionFinished"))}
      </>
    );
  } else if (step.kind === "room" || step.kind === "attendance") {
    eyebrow = t("next.ended");
    actions = (
      <>
        {attendance(main, t("detail.markHeld"))}
        {step.kind === "room" && enter(second)}
      </>
    );
  } else if (step.kind === "homework") {
    eyebrow = t("next.homework");
    actions = (
      <>
        <Link href={`/admin/sessions/${s!.id}`} className={main}>
          <NotePencil aria-hidden size={20} />
          {t("detail.afterClass")}
        </Link>
        {/* Homework for the last session is optional: a finished class can still go on. */}
        {finished && nextCourse(second)}
      </>
    );
  } else if (step.kind === "next") {
    eyebrow = t("next.next");
    actions = boardLink(main, t("next.prepareBoard"));
  } else if (finished) {
    eyebrow = t("next.finished");
    actions = nextCourse(main);
  }

  return (
    <section aria-labelledby="next-step" className="space-y-3 rounded-card bg-ocean p-5 text-white">
      {eyebrow && <p className="text-sm font-bold text-whale">{eyebrow}</p>}
      {s && (
        <div>
          <h2
            id="next-step"
            className="font-sans text-xl font-extrabold normal-case tracking-normal text-white"
          >
            {title}
          </h2>
          <p className="text-sm text-white/75">{when(s)}</p>
        </div>
      )}
      {!s && (
        <h2 id="next-step" className="sr-only">
          {t("next.progress")}
        </h2>
      )}
      <div aria-hidden="true" className="flex gap-0.5">
        {sessions.map((x) => (
          <span
            key={x.id}
            className={`h-1.5 flex-1 rounded-sm ${x.phase === "held" ? "bg-whale" : x.phase === "cancelled" ? "bg-white/15" : "bg-white/25"}`}
          />
        ))}
      </div>
      <p className="text-sm text-white/75">
        {t("detail.heldOf", { held: n(held), total: n(sessionCount) })}
        {" · "}
        {t("detail.cancelledCount", { count: cancelled })}
      </p>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      {nextLocked && <p className="text-xs text-white/60">{nextLocked}</p>}
    </section>
  );
}
