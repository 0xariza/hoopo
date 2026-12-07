import { and, desc, eq, isNotNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  assignmentRecipients,
  assignments,
  sessionBoards,
  sessions,
  submissions,
} from "@/db/schema";
import { listInvoiceRows } from "@/server/billing/reports";

export type ClassPrep = {
  /** A board was prepared for the session. */
  board: boolean;
  /** The class's latest homework before this session: hand-ins of how many; null with none. */
  homework: { handedIn: number; recipients: number } | null;
  /** Learners of this class who still owe tuition on an issued invoice. */
  owing: { fullNameFa: string; fullNameEn: string | null }[];
};

/** What the teacher should know before one of their sessions starts (the dashboard's next class). */
export async function classPrep(
  teacherId: string,
  session: { id: string; classId: string; startsAt: Date },
  now: Date,
): Promise<ClassPrep> {
  const [board, [homework], invoices] = await Promise.all([
    db
      .select({ id: sessionBoards.sessionId })
      .from(sessionBoards)
      .where(and(eq(sessionBoards.sessionId, session.id), eq(sessionBoards.teacherId, teacherId))),
    db
      .select({
        recipients: sql<number>`(select count(*)::int from ${assignmentRecipients} r where r.assignment_id = ${assignments.id})`,
        handedIn: sql<number>`(select count(*)::int from ${submissions} s where s.assignment_id = ${assignments.id})`,
      })
      .from(assignments)
      .innerJoin(sessions, eq(sessions.id, assignments.sessionId))
      .where(
        and(
          eq(assignments.teacherId, teacherId),
          eq(sessions.classId, session.classId),
          lt(sessions.startsAt, session.startsAt),
          isNotNull(assignments.publishedAt),
        ),
      )
      .orderBy(desc(sessions.startsAt), desc(assignments.createdAt))
      .limit(1),
    listInvoiceRows(teacherId, now),
  ]);
  const owing = new Map(
    invoices
      .filter(
        (i) =>
          i.classId === session.classId &&
          i.left > 0 &&
          (i.state === "open" || i.state === "overdue" || i.state === "partial"),
      )
      .map((i) => [i.studentId, { fullNameFa: i.fullNameFa, fullNameEn: i.fullNameEn }]),
  );
  return { board: board.length > 0, homework: homework ?? null, owing: [...owing.values()] };
}
