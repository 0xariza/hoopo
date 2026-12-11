import { randomUUID } from "node:crypto";
import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  boardFiles,
  files,
  lessonPlans,
  planFolders,
  sessionPlans,
  sessions,
  teachers,
} from "@/db/schema";
import { emptyBoard, storedBoard, type BoardDoc } from "@/lib/board/scene";
import { folderPath, freshPages, pageFiles, type Cover, type PlanLabel } from "@/lib/plans";

/** The top level when null. */
type FolderId = string | null;

const inFolder = <C extends typeof planFolders.parentId | typeof lessonPlans.folderId>(
  column: C,
  id: FolderId,
) => (id ? eq(column, id) : isNull(column));

async function teacherFolders(teacherId: string) {
  return db
    .select({ id: planFolders.id, parentId: planFolders.parentId, name: planFolders.name })
    .from(planFolders)
    .where(eq(planFolders.teacherId, teacherId));
}

/** True when the folder is the teacher's, or is the top level. */
async function ownFolder(teacherId: string, id: FolderId) {
  if (!id) return true;
  const [row] = await db
    .select({ id: planFolders.id })
    .from(planFolders)
    .where(and(eq(planFolders.id, id), eq(planFolders.teacherId, teacherId)));
  return !!row;
}

/** A plan's pages, or null for a scene that no longer parses (should not happen). */
const planDoc = (scene: unknown): BoardDoc | null => {
  const parsed = storedBoard.safeParse(scene);
  return parsed.success ? parsed.data : null;
};

/**
 * One folder of the teacher's library (the top when null): its path, its folders, then its plans.
 * Null when the folder isn't theirs.
 */
export async function folderView(teacherId: string, folderId: FolderId) {
  const all = await teacherFolders(teacherId);
  if (folderId && !all.some((f) => f.id === folderId)) return null;
  const path = folderPath(all, folderId).map(({ id, name }) => ({ id, name }));
  const [folders, plans, perFolder] = await Promise.all([
    db
      .select({ id: planFolders.id, name: planFolders.name, color: planFolders.color })
      .from(planFolders)
      .where(and(eq(planFolders.teacherId, teacherId), inFolder(planFolders.parentId, folderId)))
      .orderBy(planFolders.name),
    db
      .select({
        id: lessonPlans.id,
        name: lessonPlans.name,
        color: lessonPlans.color,
        pages: sql<number>`jsonb_array_length(${lessonPlans.scene}->'pages')`.mapWith(Number),
        uses: count(sessionPlans.sessionId),
        updatedAt: lessonPlans.updatedAt,
      })
      .from(lessonPlans)
      .leftJoin(sessionPlans, eq(sessionPlans.planId, lessonPlans.id))
      .where(and(eq(lessonPlans.teacherId, teacherId), inFolder(lessonPlans.folderId, folderId)))
      .groupBy(lessonPlans.id)
      .orderBy(desc(lessonPlans.updatedAt)),
    db
      .select({ folderId: lessonPlans.folderId, n: count() })
      .from(lessonPlans)
      .where(eq(lessonPlans.teacherId, teacherId))
      .groupBy(lessonPlans.folderId),
  ]);
  return {
    path,
    folders: folders.map((f) => ({
      ...f,
      color: f.color as Cover,
      folders: all.filter((c) => c.parentId === f.id).length,
      plans: perFolder.find((c) => c.folderId === f.id)?.n ?? 0,
    })),
    plans: plans.map((p) => ({ ...p, color: p.color as Cover })),
  };
}

/** A new folder inside one of the teacher's folders (or at the top); null when that isn't theirs. */
export async function createFolder(teacherId: string, parentId: FolderId, label: PlanLabel) {
  if (!(await ownFolder(teacherId, parentId))) return null;
  const [row] = await db
    .insert(planFolders)
    .values({ teacherId, parentId, ...label })
    .returning({ id: planFolders.id });
  return row.id;
}

/** Renames and recolours one of the teacher's folders. */
export async function updateFolder(teacherId: string, id: string, label: PlanLabel) {
  const rows = await db
    .update(planFolders)
    .set(label)
    .where(and(eq(planFolders.id, id), eq(planFolders.teacherId, teacherId)))
    .returning({ id: planFolders.id });
  return rows.length > 0;
}

/** Deletes one of the teacher's folders, only when it holds no folder and no plan. */
export async function deleteFolder(teacherId: string, id: string) {
  if (!(await ownFolder(teacherId, id))) return "notFound" as const;
  const [[folders], [plans]] = await Promise.all([
    db.select({ n: count() }).from(planFolders).where(eq(planFolders.parentId, id)),
    db.select({ n: count() }).from(lessonPlans).where(eq(lessonPlans.folderId, id)),
  ]);
  if (folders.n || plans.n) return "notEmpty" as const;
  await db.delete(planFolders).where(eq(planFolders.id, id));
  return "ok" as const;
}

/**
 * A new plan in one of the teacher's folders (or at the top), one blank page unless given its
 * pages; null when the folder isn't theirs.
 */
export async function createPlan(
  teacherId: string,
  folderId: FolderId,
  label: PlanLabel,
  doc: BoardDoc = emptyBoard(randomUUID()),
) {
  if (!(await ownFolder(teacherId, folderId))) return null;
  const [row] = await db
    .insert(lessonPlans)
    .values({ teacherId, folderId, ...label, scene: doc })
    .returning({ id: lessonPlans.id });
  return row.id;
}

/** One of the teacher's plans with its pages and its folder's path; null when it isn't theirs. */
export async function teacherPlan(teacherId: string, id: string) {
  const [row] = await db
    .select()
    .from(lessonPlans)
    .where(and(eq(lessonPlans.id, id), eq(lessonPlans.teacherId, teacherId)));
  const doc = row && planDoc(row.scene);
  if (!doc) return null;
  const path = folderPath(await teacherFolders(teacherId), row.folderId);
  return {
    plan: { id: row.id, name: row.name, color: row.color as Cover, folderId: row.folderId },
    path: path.map(({ id, name }) => ({ id, name })),
    doc,
  };
}

/** Saves a plan's pages; false when it isn't the teacher's. */
export async function savePlan(teacherId: string, id: string, doc: BoardDoc) {
  const rows = await db
    .update(lessonPlans)
    .set({ scene: doc })
    .where(and(eq(lessonPlans.id, id), eq(lessonPlans.teacherId, teacherId)))
    .returning({ id: lessonPlans.id });
  return rows.length > 0;
}

/** Renames and recolours one of the teacher's plans. */
export async function updatePlan(teacherId: string, id: string, label: PlanLabel) {
  const rows = await db
    .update(lessonPlans)
    .set(label)
    .where(and(eq(lessonPlans.id, id), eq(lessonPlans.teacherId, teacherId)))
    .returning({ id: lessonPlans.id });
  return rows.length > 0;
}

/** Moves one of the teacher's plans into another of their folders (or to the top). */
export async function movePlan(teacherId: string, id: string, folderId: FolderId) {
  if (!(await ownFolder(teacherId, folderId))) return false;
  const rows = await db
    .update(lessonPlans)
    .set({ folderId })
    .where(and(eq(lessonPlans.id, id), eq(lessonPlans.teacherId, teacherId)))
    .returning({ id: lessonPlans.id });
  return rows.length > 0;
}

/** A copy of one of the teacher's plans, next to it, under the given name; its id, or null. */
export async function copyPlan(teacherId: string, id: string, name: string) {
  const found = await teacherPlan(teacherId, id);
  return found
    ? createPlan(teacherId, found.plan.folderId, { name, color: found.plan.color }, found.doc)
    : null;
}

/** Deletes one of the teacher's plans; the sessions it was copied into keep their copies. */
export async function deletePlan(teacherId: string, id: string) {
  const rows = await db
    .delete(lessonPlans)
    .where(and(eq(lessonPlans.id, id), eq(lessonPlans.teacherId, teacherId)))
    .returning({ id: lessonPlans.id });
  return rows.length > 0;
}

/** The teacher's user id, for a session of theirs. */
async function ownSession(teacherId: string, sessionId: string) {
  const [row] = await db
    .select({ userId: teachers.userId })
    .from(sessions)
    .innerJoin(teachers, eq(teachers.id, sessions.teacherId))
    .where(and(eq(sessions.id, sessionId), eq(sessions.teacherId, teacherId)));
  return row?.userId ?? null;
}

/**
 * A plan's pages for one of the teacher's sessions, to add to its board or to start it with: new
 * page ids, the plan's images readable by the session's learners, and the plan noted as used
 * there. Null when the session or the plan isn't the teacher's.
 */
export async function planPagesForSession(teacherId: string, sessionId: string, planId: string) {
  const userId = await ownSession(teacherId, sessionId);
  const found = userId && (await teacherPlan(teacherId, planId));
  if (!found) return null;
  const pages = freshPages(found.doc.pages, randomUUID);
  const uploads = pageFiles(pages);
  await db.transaction(async (tx) => {
    // Only the teacher's own uploads, so a plan can't open someone else's file to learners.
    const own = uploads.length
      ? await tx
          .select({ id: files.id })
          .from(files)
          .where(and(inArray(files.id, uploads), eq(files.ownerUserId, userId)))
      : [];
    if (own.length)
      await tx
        .insert(boardFiles)
        .values(own.map((f) => ({ sessionId, fileId: f.id })))
        .onConflictDoNothing();
    await tx
      .insert(sessionPlans)
      .values({ sessionId, planId })
      .onConflictDoUpdate({
        target: [sessionPlans.sessionId, sessionPlans.planId],
        set: { at: new Date() },
      });
  });
  return { name: found.plan.name, folderId: found.plan.folderId, pages };
}

/** Whether the teacher has made any lesson plan yet. */
export async function hasPlans(teacherId: string) {
  const [row] = await db
    .select({ id: lessonPlans.id })
    .from(lessonPlans)
    .where(eq(lessonPlans.teacherId, teacherId))
    .limit(1);
  return Boolean(row);
}

/** The plan last copied into one of the teacher's sessions, if it still exists. */
export async function sessionPlan(teacherId: string, sessionId: string) {
  const [row] = await db
    .select({ id: lessonPlans.id, name: lessonPlans.name, folderId: lessonPlans.folderId })
    .from(sessionPlans)
    .innerJoin(lessonPlans, eq(lessonPlans.id, sessionPlans.planId))
    .where(and(eq(sessionPlans.sessionId, sessionId), eq(lessonPlans.teacherId, teacherId)))
    .orderBy(desc(sessionPlans.at))
    .limit(1);
  return row ?? null;
}

/** A lesson plan's image (a page uploaded in the plan editor): the teacher who uploaded it reads it. */
export async function readablePlanFile(userId: string, fileId: string) {
  const [file] = await db
    .select()
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.ownerUserId, userId)));
  return file ?? null;
}
