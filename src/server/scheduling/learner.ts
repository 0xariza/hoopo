import { and, asc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  classes,
  enrollments,
  sessionBoards,
  sessionParticipants,
  sessions,
  students,
} from "@/db/schema";
import { fromTehranTime, tehranDateKey } from "@/lib/format";
import { freeLearnerCancels } from "@/lib/learner-cancels";
import { addDays } from "@/lib/schedule";
import type { CefrLevel } from "../classes/classes";
import { sessionPhase, type SessionPhase } from "../classes/sessions";
import { windowError } from "../live/room";

/** How far ahead a learner's schedule looks. */
export const LEARNER_SCHEDULE_DAYS = 14;

export type LearnerSession = {
  id: string;
  nameFa: string;
  nameEn: string | null;
  level: CefrLevel;
  type: "private" | "group";
  kind: "class" | "makeup";
  /** Regular sessions only: its place in the course, and the course length. */
  number: number | null;
  sessionCount: number;
  startsAt: Date;
  endsAt: Date;
  phase: SessionPhase;
  /** The room is open to learners now (5 min before until the end). */
  canJoin: boolean;
  cancelReason: string | null;
  /** Who cancelled it; a learner's cancel is charged after the month's free one. */
  cancelledBy: "teacher" | "learner" | null;
  cancelCharged: boolean;
  movedFrom: Date | null;
  /** What the teacher logged for a held session. */
  topics: string | null;
  /** The session has a class board (learners may look at it once the class is over). */
  hasBoard: boolean;
};

/**
 * A learner's sessions for `days` days from `start` ("YYYY-MM-DD", Tehran; today by default),
 * cancelled ones included: their classes' regular sessions while they hold a place, and make-ups
 * they're invited to.
 */
export async function learnerSchedule(
  userId: string,
  now = new Date(),
  start = tehranDateKey(now),
  days = LEARNER_SCHEDULE_DAYS,
): Promise<LearnerSession[]> {
  const from = fromTehranTime(start, "00:00");
  const to = fromTehranTime(addDays(start, days), "00:00");
  const rows = await db
    .select({
      id: sessions.id,
      nameFa: classes.nameFa,
      nameEn: classes.nameEn,
      level: classes.level,
      type: classes.type,
      kind: sessions.kind,
      number: sql<number | null>`case when ${sessions.kind} = 'class' then (
        select count(*)::int from ${sessions} n
        where n.class_id = ${sessions.classId} and n.kind = 'class' and n.starts_at <= ${sessions.startsAt}
      ) end`,
      sessionCount: classes.sessionCount,
      status: sessions.status,
      startsAt: sessions.startsAt,
      endsAt: sessions.endsAt,
      cancelReason: sessions.cancelReason,
      cancelledBy: sessions.cancelledBy,
      classId: sessions.classId,
      movedFrom: sessions.movedFrom,
      topics: sql<
        string | null
      >`case when ${sessions.afterClassSentAt} is not null then ${sessions.topics} end`,
      hasBoard: sql<boolean>`exists (select 1 from ${sessionBoards} b where b.session_id = ${sessions.id})`,
    })
    .from(sessions)
    .innerJoin(classes, eq(classes.id, sessions.classId))
    .innerJoin(students, eq(students.userId, userId))
    .where(
      and(
        gte(sessions.startsAt, from),
        lt(sessions.startsAt, to),
        or(
          and(
            eq(sessions.kind, "class"),
            sql`exists (select 1 from ${enrollments} e where e.class_id = ${sessions.classId} and e.student_id = ${students.id} and e.status = 'active')`,
          ),
          and(
            eq(sessions.kind, "makeup"),
            sql`exists (select 1 from ${sessionParticipants} p where p.session_id = ${sessions.id} and p.student_id = ${students.id})`,
          ),
        ),
      ),
    )
    .orderBy(asc(sessions.startsAt));
  const classIds = [
    ...new Set(rows.filter((r) => r.cancelledBy === "learner").map((r) => r.classId)),
  ];
  const free = freeLearnerCancels(
    classIds.length
      ? await db
          .select({
            id: sessions.id,
            startsAt: sessions.startsAt,
            status: sessions.status,
            cancelledBy: sessions.cancelledBy,
          })
          .from(sessions)
          .where(and(inArray(sessions.classId, classIds), eq(sessions.cancelledBy, "learner")))
      : [],
  );
  return rows.map(({ status, ...r }) => ({
    ...r,
    cancelCharged: r.cancelledBy === "learner" && !free.has(r.id),
    phase: sessionPhase({ status, startsAt: r.startsAt, endsAt: r.endsAt }, now),
    canJoin:
      windowError("student", { status, startsAt: r.startsAt, endsAt: r.endsAt }, now) === null,
  }));
}
