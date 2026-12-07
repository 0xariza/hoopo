import { and, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  assignments,
  attendance,
  classes,
  enrollments,
  sessions,
  students,
  submissions,
  teacherLearners,
} from "@/db/schema";
import { tehranDateKey } from "@/lib/format";
import { listInvoiceRows } from "@/server/billing/reports";
import type { ClassCard } from "./classes";

/** One running class at a glance: where the course is, what's next, and what needs the teacher. */
export type ClassInsight = {
  /** Sessions that are not cancelled, and how many of them are held. */
  sessions: { held: number; total: number };
  next: Date | null;
  /** Past sessions still waiting for attendance. */
  toMark: number;
  /** Share of present marks in the last 30 days, 0–1; null with no marks yet. */
  attendance: number | null;
  /** Tuition still owed on issued invoices, in toman. */
  owed: number;
  /** Homework answers waiting for review. */
  toReview: number;
};

export type ClassOverview = {
  byClass: Record<string, ClassInsight>;
  week: { sessions: number; today: number; firstToday: Date | null };
  attendance: { rate: number | null; absences: number };
  owed: { total: number; learners: number; overdue: number };
  todo: { toMark: number; toReview: number };
  freeSeats: number;
  /** Active learners who aren't in any running class. */
  withoutClass: { id: string; fullNameFa: string; fullNameEn: string | null }[];
};

const isRunning = (c: ClassCard) => c.state === "open" || c.state === "full";
const DAY = 86_400_000;

/** The numbers behind the classes page: per running class, and for the teacher as a whole. */
export async function classOverview(
  teacherId: string,
  cards: ClassCard[],
  now: Date,
): Promise<ClassOverview> {
  const running = cards.filter(isRunning);
  const ids = running.map((c) => c.id);
  const monthAgo = new Date(now.getTime() - 30 * DAY);
  const weekAhead = new Date(now.getTime() + 7 * DAY);
  const none = [] as never[];

  const [sessionRows, marks, reviews, invoices, withoutClass] = await Promise.all([
    ids.length
      ? db
          .select({
            classId: sessions.classId,
            startsAt: sessions.startsAt,
            endsAt: sessions.endsAt,
            status: sessions.status,
          })
          .from(sessions)
          .where(and(inArray(sessions.classId, ids), ne(sessions.status, "cancelled")))
      : none,
    ids.length
      ? db
          .select({
            classId: sessions.classId,
            status: attendance.status,
            n: sql<number>`count(*)::int`,
          })
          .from(attendance)
          .innerJoin(sessions, eq(sessions.id, attendance.sessionId))
          .where(and(inArray(sessions.classId, ids), gte(sessions.startsAt, monthAgo)))
          .groupBy(sessions.classId, attendance.status)
      : none,
    ids.length
      ? db
          .select({ classId: sessions.classId, n: sql<number>`count(*)::int` })
          .from(submissions)
          .innerJoin(assignments, eq(assignments.id, submissions.assignmentId))
          .innerJoin(sessions, eq(sessions.id, assignments.sessionId))
          .where(and(inArray(sessions.classId, ids), eq(submissions.status, "submitted")))
          .groupBy(sessions.classId)
      : none,
    listInvoiceRows(teacherId, now),
    db
      .select({ id: students.id, fullNameFa: students.fullNameFa, fullNameEn: students.fullNameEn })
      .from(teacherLearners)
      .innerJoin(students, eq(students.id, teacherLearners.studentId))
      .where(
        and(
          eq(teacherLearners.teacherId, teacherId),
          eq(teacherLearners.status, "active"),
          sql`not exists (
          select 1 from ${enrollments} e join ${classes} c on c.id = e.class_id
          where e.student_id = ${teacherLearners.studentId} and e.status = 'active'
            and c.teacher_id = ${teacherId} and c.archived_at is null
            and exists (select 1 from ${sessions} s where s.class_id = c.id and s.status = 'scheduled'))`,
        ),
      ),
  ]);

  const owing = invoices.filter(
    (i) => i.left > 0 && (i.state === "open" || i.state === "overdue" || i.state === "partial"),
  );
  const byClass: Record<string, ClassInsight> = {};
  for (const id of ids) {
    const mine = sessionRows.filter((s) => s.classId === id);
    const upcoming = mine
      .filter((s) => s.status === "scheduled" && s.endsAt > now)
      .map((s) => s.startsAt)
      .sort((x, y) => x.getTime() - y.getTime());
    const classMarks = marks.filter((m) => m.classId === id);
    const marked = classMarks.reduce((n, m) => n + m.n, 0);
    const present = classMarks.find((m) => m.status === "present")?.n ?? 0;
    byClass[id] = {
      sessions: { held: mine.filter((s) => s.status === "held").length, total: mine.length },
      next: upcoming[0] ?? null,
      toMark: mine.filter((s) => s.status === "scheduled" && s.endsAt <= now).length,
      attendance: marked ? present / marked : null,
      owed: owing.filter((i) => i.classId === id).reduce((n, i) => n + i.left, 0),
      toReview: reviews.find((r) => r.classId === id)?.n ?? 0,
    };
  }

  const today = tehranDateKey(now);
  const week = sessionRows
    .filter((s) => s.status === "scheduled" && s.endsAt > now && s.startsAt < weekAhead)
    .map((s) => s.startsAt)
    .sort((x, y) => x.getTime() - y.getTime());
  const todays = week.filter((d) => tehranDateKey(d) === today);
  const marked = marks.reduce((n, m) => n + m.n, 0);
  const present = marks.filter((m) => m.status === "present").reduce((n, m) => n + m.n, 0);
  const all = Object.values(byClass);

  return {
    byClass,
    week: { sessions: week.length, today: todays.length, firstToday: todays[0] ?? null },
    attendance: {
      rate: marked ? present / marked : null,
      absences: marks.filter((m) => m.status === "absent").reduce((n, m) => n + m.n, 0),
    },
    owed: {
      total: owing.reduce((n, i) => n + i.left, 0),
      learners: new Set(owing.map((i) => i.studentId)).size,
      overdue: owing.filter((i) => i.state === "overdue").length,
    },
    todo: {
      toMark: all.reduce((n, c) => n + c.toMark, 0),
      toReview: all.reduce((n, c) => n + c.toReview, 0),
    },
    freeSeats: running.reduce((n, c) => n + Math.max(0, c.capacity - c.taken), 0),
    withoutClass,
  };
}

/** A learner's classes with this teacher, current ones first, for their profile. */
export async function learnerClasses(teacherId: string, studentId: string) {
  return db
    .select({
      classId: classes.id,
      nameFa: classes.nameFa,
      nameEn: classes.nameEn,
      level: classes.level,
      type: classes.type,
      status: enrollments.status,
      startedAt: enrollments.startedAt,
      endedAt: enrollments.endedAt,
    })
    .from(enrollments)
    .innerJoin(classes, eq(classes.id, enrollments.classId))
    .where(and(eq(enrollments.studentId, studentId), eq(classes.teacherId, teacherId)))
    .orderBy(sql`${enrollments.status} = 'active' desc`, desc(enrollments.startedAt));
}
