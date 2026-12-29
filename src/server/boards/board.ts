import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { boardFiles, classes, files, sessionBoards, sessions, teachers } from "@/db/schema";
import { storedBoard, type BoardDoc } from "@/lib/board/scene";
import { learnerPlace } from "../live/room";

/** A board's session, as the prepare page and the review page show it. */
const sessionColumns = {
  id: sessions.id,
  kind: sessions.kind,
  status: sessions.status,
  classId: sessions.classId,
  startsAt: sessions.startsAt,
  endsAt: sessions.endsAt,
  nameFa: classes.nameFa,
  nameEn: classes.nameEn,
  level: classes.level,
};

/**
 * A stored board, as pages (one saved before pages opens as one page). One that no longer parses
 * (should not happen) opens as no board, not an error.
 */
const parsedBoard = (stored: unknown): BoardDoc | null => {
  const parsed = storedBoard.safeParse(stored);
  return parsed.success ? parsed.data : null;
};

/** One of this teacher's sessions with its board (null when none was made yet). */
export async function teacherBoard(teacherId: string, sessionId: string) {
  const [row] = await db
    .select({ session: sessionColumns, scene: sessionBoards.scene })
    .from(sessions)
    .innerJoin(classes, eq(classes.id, sessions.classId))
    .leftJoin(sessionBoards, eq(sessionBoards.sessionId, sessions.id))
    .where(and(eq(sessions.id, sessionId), eq(sessions.teacherId, teacherId)));
  return row ? { session: row.session, doc: parsedBoard(row.scene) } : null;
}

/** The session's board, for a caller that already checked access (the classroom page). */
export async function sessionBoard(sessionId: string) {
  const [row] = await db
    .select({ scene: sessionBoards.scene })
    .from(sessionBoards)
    .where(eq(sessionBoards.sessionId, sessionId));
  return row ? parsedBoard(row.scene) : null;
}

/** Saves the teacher's board for one of their sessions; false when the session isn't theirs. */
export async function saveBoard(teacherId: string, sessionId: string, doc: BoardDoc) {
  const [own] = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.teacherId, teacherId)));
  if (!own) return false;
  await db
    .insert(sessionBoards)
    .values({ sessionId, teacherId, scene: doc })
    .onConflictDoUpdate({
      target: sessionBoards.sessionId,
      set: { scene: doc, updatedAt: new Date() },
    });
  return true;
}

/** Uploaded page images become readable by the session's teacher and learners. */
export async function linkBoardFiles(sessionId: string, fileIds: string[]) {
  if (fileIds.length)
    await db
      .insert(boardFiles)
      .values(fileIds.map((fileId) => ({ sessionId, fileId })))
      .onConflictDoNothing();
}

/**
 * A learner's read-only look at a session's board once the class is over: they need a place in
 * the session, the session must not be cancelled, and there must be a board.
 */
export async function learnerBoard(userId: string, sessionId: string, now = new Date()) {
  const [row] = await db
    .select({ session: sessionColumns, scene: sessionBoards.scene })
    .from(sessions)
    .innerJoin(classes, eq(classes.id, sessions.classId))
    .innerJoin(sessionBoards, eq(sessionBoards.sessionId, sessions.id))
    .where(eq(sessions.id, sessionId));
  if (!row || row.session.status === "cancelled" || row.session.endsAt > now) return null;
  if (!(await learnerPlace(userId, row.session))) return null;
  const doc = parsedBoard(row.scene);
  return doc && { session: row.session, doc };
}

/**
 * A board's page image, if this user is the teacher or has a place in one of the sessions it is on
 * (a lesson plan's image can be on many).
 */
export async function readableBoardFile(userId: string, fileId: string) {
  const rows = await db
    .select({
      file: files,
      sessionId: boardFiles.sessionId,
      kind: sessions.kind,
      classId: sessions.classId,
      teacherUserId: teachers.userId,
    })
    .from(boardFiles)
    .innerJoin(files, eq(files.id, boardFiles.fileId))
    .innerJoin(sessions, eq(sessions.id, boardFiles.sessionId))
    .innerJoin(teachers, eq(teachers.id, sessions.teacherId))
    .where(eq(boardFiles.fileId, fileId));
  for (const row of rows) {
    if (row.teacherUserId === userId) return row.file;
    const place = await learnerPlace(userId, {
      id: row.sessionId,
      kind: row.kind,
      classId: row.classId,
    });
    if (place) return row.file;
  }
  return null;
}
