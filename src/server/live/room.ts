import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  classes,
  enrollments,
  sessionParticipants,
  sessionRemovals,
  sessions,
  students,
  teachers,
} from "@/db/schema";
import type { CefrLevel } from "../classes/classes";

/** The class's active learners plus a make-up's invited ones: what the room is sized for. */
export const learnerCount = sql<number>`(
  (select count(*)::int from ${enrollments} e where e.class_id = ${sessions.classId} and e.status = 'active')
  + (select count(*)::int from ${sessionParticipants} p where p.session_id = ${sessions.id}))`;
import type { SessionUser } from "../auth/sessions";
import { isStudent, isTeacher } from "../auth/policy";
import {
  roomWindow,
  type RoomRole,
  LEARNER_EARLY_MINUTES,
  TEACHER_EARLY_MINUTES,
  TEACHER_LATE_MINUTES,
} from "@/lib/room-window";

export { LEARNER_EARLY_MINUTES, TEACHER_EARLY_MINUTES, TEACHER_LATE_MINUTES, roomWindow };

export type { RoomRole };

/** Error keys map to messages under `Classroom.errors`. */
export type RoomError = "notFound" | "closed" | "tooEarly" | "ended" | "removed";

export type RoomInfo = {
  sessionId: string;
  classId: string;
  /** LiveKit room name. */
  room: string;
  role: RoomRole;
  /** Who the others see: Mona's display name, a learner's first name only. */
  name: string;
  nameFa: string;
  nameEn: string | null;
  level: CefrLevel;
  kind: "class" | "makeup";
  /** The session's learners (the room holds these plus Mona and spares). */
  capacity: number;
  startsAt: Date;
  endsAt: Date;
  /** When the room shuts for this person (the token expires then). */
  closesAt: Date;
  /** The teacher's identity in the room (their user id). */
  teacherUserId: string;
};

export const roomName = (sessionId: string) => `s_${sessionId}`;

/** The session a class room belongs to (level-check rooms and others have none). */
export const sessionIdOfRoom = (room: string) =>
  /^s_[0-9a-f-]{36}$/i.test(room) ? room.slice(2) : null;

/**
 * The window rule alone: only a scheduled session opens, and only inside the window. Once the
 * teacher ends the class from the room, only the teacher may come back in.
 */
export function windowError(
  role: RoomRole,
  s: {
    status: "scheduled" | "held" | "cancelled";
    startsAt: Date;
    endsAt: Date;
    roomEndedAt?: Date | null;
  },
  now: Date,
): RoomError | null {
  if (s.status !== "scheduled") return "closed";
  if (role !== "teacher" && s.roomEndedAt) return "ended";
  const { opensAt, closesAt } = roomWindow(role, s);
  if (now < opensAt) return "tooEarly";
  if (now > closesAt) return "ended";
  return null;
}

/** First word of a name: classmates see each other's first names only. */
export const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? full;

/**
 * Whether this user may be in this session's room now (PLAN §4 room-join rule). The teacher may
 * enter their own sessions; a learner needs an active place in the class (regular sessions) or an
 * invitation (make-ups), and must not have been removed from it.
 */
export async function roomFor(
  user: SessionUser,
  sessionId: string,
  now = new Date(),
): Promise<
  | { ok: true; room: RoomInfo }
  | { ok: false; error: RoomError; /** With `tooEarly`. */ opensAt?: Date }
> {
  const role: RoomRole | null = isTeacher(user.role)
    ? "teacher"
    : isStudent(user.role)
      ? "student"
      : null;
  if (!role || !/^[0-9a-f-]{36}$/i.test(sessionId)) return { ok: false, error: "notFound" };

  const [s] = await db
    .select({
      status: sessions.status,
      kind: sessions.kind,
      startsAt: sessions.startsAt,
      endsAt: sessions.endsAt,
      roomEndedAt: sessions.roomEndedAt,
      classId: sessions.classId,
      nameFa: classes.nameFa,
      nameEn: classes.nameEn,
      level: classes.level,
      capacity: learnerCount,
      teacherUserId: teachers.userId,
    })
    .from(sessions)
    .innerJoin(classes, eq(classes.id, sessions.classId))
    .innerJoin(teachers, eq(teachers.id, sessions.teacherId))
    .where(eq(sessions.id, sessionId));
  if (!s || (role === "teacher" && s.teacherUserId !== user.id))
    return { ok: false, error: "notFound" };

  let name = user.displayName;
  if (role === "student") {
    const learner = await learnerPlace(user.id, { id: sessionId, ...s });
    if (!learner) return { ok: false, error: "notFound" };
    name = firstName(learner.fullNameFa);

    const [removed] = await db
      .select({ at: sessionRemovals.removedAt })
      .from(sessionRemovals)
      .where(and(eq(sessionRemovals.sessionId, sessionId), eq(sessionRemovals.userId, user.id)));
    if (removed) return { ok: false, error: "removed" };
  }

  const error = windowError(role, s, now);
  if (error === "tooEarly") return { ok: false, error, opensAt: roomWindow(role, s).opensAt };
  if (error) return { ok: false, error };
  return {
    ok: true,
    room: {
      sessionId,
      classId: s.classId,
      room: roomName(sessionId),
      role,
      name,
      nameFa: s.nameFa,
      nameEn: s.nameEn,
      level: s.level,
      kind: s.kind,
      capacity: s.capacity,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      closesAt: roomWindow(role, s).closesAt,
      teacherUserId: s.teacherUserId,
    },
  };
}

/**
 * The learner, if this user has a place in the session: an active place in the class (regular
 * sessions) or an invitation (make-ups).
 */
export async function learnerPlace(
  userId: string,
  s: { id: string; kind: "class" | "makeup"; classId: string },
) {
  const [learner] = await db
    .select({ id: students.id, fullNameFa: students.fullNameFa })
    .from(students)
    .where(eq(students.userId, userId));
  if (!learner) return null;
  const [place] =
    s.kind === "class"
      ? await db
          .select({ id: enrollments.id })
          .from(enrollments)
          .where(
            and(
              eq(enrollments.classId, s.classId),
              eq(enrollments.studentId, learner.id),
              eq(enrollments.status, "active"),
            ),
          )
      : await db
          .select({ id: sessionParticipants.studentId })
          .from(sessionParticipants)
          .where(
            and(
              eq(sessionParticipants.sessionId, s.id),
              eq(sessionParticipants.studentId, learner.id),
            ),
          );
  return place ? learner : null;
}

/**
 * The session a class's share link is for: its current or next regular session that the teacher
 * hasn't ended yet. (`/j/<classId>` links from before guest links go here too.)
 */
export async function shareLinkSession(classId: string, now = new Date()) {
  if (!/^[0-9a-f-]{36}$/i.test(classId)) return null;
  const [s] = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.classId, classId),
        eq(sessions.kind, "class"),
        eq(sessions.status, "scheduled"),
        isNull(sessions.roomEndedAt),
        gt(sessions.endsAt, now),
      ),
    )
    .orderBy(asc(sessions.startsAt))
    .limit(1);
  return s?.id ?? null;
}

/** The teacher ended the class from the room: learners and guests can't come back in. */
export async function recordRoomEnd(sessionId: string, now = new Date()) {
  await db.update(sessions).set({ roomEndedAt: now }).where(eq(sessions.id, sessionId));
}

/** Mona removed someone: their next token for this session is refused. */
export async function recordRemoval(sessionId: string, userId: string) {
  await db.insert(sessionRemovals).values({ sessionId, userId }).onConflictDoNothing();
}
