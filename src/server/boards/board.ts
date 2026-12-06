import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { boardFiles, classes, files, sessionBoards, sessions, teachers } from "@/db/schema";
import { boardScene, type Scene } from "@/lib/board/scene";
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

/** A stored scene that no longer parses (should not happen) opens as no board, not an error. */
const parsedScene = (scene: unknown): Scene | null => {
  const parsed = boardScene.safeParse(scene);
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
  return row ? { session: row.session, scene: parsedScene(row.scene) } : null;
}

/** The session's board, for a caller that already checked access (the classroom page). */
export async function sessionScene(sessionId: string) {
  const [row] = await db
    .select({ scene: sessionBoards.scene })
    .from(sessionBoards)
    .where(eq(sessionBoards.sessionId, sessionId));
  return row ? parsedScene(row.scene) : null;
}

/** Saves the teacher's board for one of their sessions; false when the session isn't theirs. */
export async function saveBoard(teacherId: string, sessionId: string, scene: Scene) {
  const [own] = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.teacherId, teacherId)));
  if (!own) return false;
  await db
    .insert(sessionBoards)
    .values({ sessionId, teacherId, scene })
    .onConflictDoUpdate({
      target: sessionBoards.sessionId,
      set: { scene, updatedAt: new Date() },
    });
  return true;
}

/** Uploaded page images become readable by the session's teacher and learners. */
export async function linkBoardFiles(sessionId: string, fileIds: string[]) {
  if (fileIds.length)
    await db.insert(boardFiles).values(fileIds.map((fileId) => ({ sessionId, fileId })));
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
  const scene = parsedScene(row.scene);
  return scene && { session: row.session, scene };
}

/** A board's page image, if this user is the session's teacher or has a place in the session. */
export async function readableBoardFile(userId: string, fileId: string) {
  const [row] = await db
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
  if (!row) return null;
  if (row.teacherUserId === userId) return row.file;
  const place = await learnerPlace(userId, {
    id: row.sessionId,
    kind: row.kind,
    classId: row.classId,
  });
  return place ? row.file : null;
}
