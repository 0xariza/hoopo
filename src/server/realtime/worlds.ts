import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { students, teacherLearners, teachers } from "@/db/schema";
import type { SessionUser } from "../auth/sessions";
import { isStudent, isTeacher } from "../auth/policy";

/** Whose changes this user sees: a teacher their own; a learner each of their teachers'. */
export async function teacherIdsOf(user: Pick<SessionUser, "id" | "role">): Promise<string[]> {
  if (isTeacher(user.role)) {
    const rows = await db
      .select({ id: teachers.id })
      .from(teachers)
      .where(eq(teachers.userId, user.id));
    return rows.map((r) => r.id);
  }
  if (isStudent(user.role)) {
    const rows = await db
      .select({ id: teacherLearners.teacherId })
      .from(teacherLearners)
      .innerJoin(students, eq(students.id, teacherLearners.studentId))
      .where(eq(students.userId, user.id));
    return rows.map((r) => r.id);
  }
  return [];
}
