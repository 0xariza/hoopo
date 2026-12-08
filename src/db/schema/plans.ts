import {
  type AnyPgColumn,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { sessions } from "./classes";
import { id, timestamps } from "./_shared";
import { teachers } from "./identity";

/**
 * A teacher's lesson plan folders (design: canvas “Hoopo — Whiteboard”, “Lesson plans”, 2026-12-08).
 * Folders nest without a limit; one at the top has no parent. A folder holds folders and plans, and
 * is deleted only when empty (its keys refuse it too; a teacher's removal takes them all). The cover colour is checked by
 * `COVERS` (src/lib/plans.ts).
 */
export const planFolders = pgTable(
  "plan_folders",
  {
    id: id(),
    teacherId: uuid()
      .notNull()
      .references(() => teachers.id, { onDelete: "cascade" }),
    parentId: uuid().references((): AnyPgColumn => planFolders.id, { onDelete: "no action" }),
    name: text().notNull(),
    color: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.teacherId, t.parentId)],
);

/**
 * A lesson plan: a notebook of board pages, a template the teacher copies into sessions. Its scene
 * is a `boardDoc` (src/lib/board/scene.ts), checked on every save.
 */
export const lessonPlans = pgTable(
  "lesson_plans",
  {
    id: id(),
    teacherId: uuid()
      .notNull()
      .references(() => teachers.id, { onDelete: "cascade" }),
    folderId: uuid().references(() => planFolders.id, { onDelete: "no action" }),
    name: text().notNull(),
    color: text().notNull(),
    scene: jsonb().notNull(),
    ...timestamps,
  },
  (t) => [index().on(t.teacherId, t.folderId)],
);

/**
 * The plans copied into a session's board: "used in N sessions", and the plan "Save to plan"
 * offers. Deleting a plan forgets these rows; the sessions keep their copies.
 */
export const sessionPlans = pgTable(
  "session_plans",
  {
    sessionId: uuid()
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    planId: uuid()
      .notNull()
      .references(() => lessonPlans.id, { onDelete: "cascade" }),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.planId] }), index().on(t.planId)],
);
