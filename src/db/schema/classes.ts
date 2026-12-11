import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  index,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { id, timestamps } from "./_shared";
import {
  attendanceStatusEnum,
  cefrLevelEnum,
  classBillingEnum,
  classTypeEnum,
  enrollmentStatusEnum,
  sessionKindEnum,
  sessionStatusEnum,
  cancelledByEnum,
} from "./enums";
import { students, teachers } from "./identity";
import { classPathStations } from "./paths";

/**
 * A class runs a fixed number of sessions from `startsOn` on its weekly slots. A private class has
 * one learner and is paid per session; a group class takes any number and is paid per learner,
 * per session or for the whole course (`billing`). A class is finished once no session is still
 * scheduled.
 */
export const classes = pgTable(
  "classes",
  {
    id: id(),
    teacherId: uuid()
      .notNull()
      .references(() => teachers.id, { onDelete: "restrict" }),
    nameFa: text().notNull(),
    /** Shown in the English UI; falls back to the Persian name when empty. */
    nameEn: text(),
    level: cefrLevelEnum().notNull(),
    type: classTypeEnum().notNull(),
    billing: classBillingEnum().notNull(),
    sessionCount: smallint().notNull(),
    sessionMinutes: smallint().notNull(),
    /** Tehran calendar date of the first session. */
    startsOn: date({ mode: "string" }).notNull(),
    /** Toman, per learner: per held session, or for the whole course (see `billing`). */
    priceToman: bigint({ mode: "number" }).notNull(),
    description: text(),
    /** Group classes only: shown on the landing page while seats are free. */
    isPublic: boolean().notNull().default(false),
    archivedAt: timestamp({ withTimezone: true }),
    /**
     * Paid per session: the start of the last session the end-of-class sweep has billed. The sweep
     * runs again only for a session after it, so it never re-drafts an invoice the teacher deleted.
     */
    billedThrough: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    check("classes_billing_check", sql`${t.type} = 'group' or ${t.billing} = 'session'`),
    check("classes_session_count_check", sql`${t.sessionCount} between 1 and 60`),
    check("classes_session_minutes_check", sql`${t.sessionMinutes} between 15 and 240`),
    check("classes_price_check", sql`${t.priceToman} >= 0`),
    check("classes_public_check", sql`not (${t.isPublic} and ${t.type} = 'private')`),
    index().on(t.archivedAt),
  ],
);

/** Weekly times, in Tehran wall-clock time. Weekday 0 = Saturday … 6 = Friday. */
export const classSlots = pgTable(
  "class_slots",
  {
    id: id(),
    classId: uuid()
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    weekday: smallint().notNull(),
    startTime: time().notNull(),
  },
  (t) => [
    uniqueIndex().on(t.classId, t.weekday),
    check("class_slots_weekday_check", sql`${t.weekday} between 0 and 6`),
  ],
);

/**
 * One meeting. Teacher overlaps are refused by an exclusion constraint (custom migration) on
 * every session that isn't cancelled. Make-up sessions list their learners in
 * `session_participants`; class sessions are for the class's active learners.
 */
export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    teacherId: uuid()
      .notNull()
      .references(() => teachers.id, { onDelete: "restrict" }),
    classId: uuid()
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    kind: sessionKindEnum().notNull().default("class"),
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    status: sessionStatusEnum().notNull().default("scheduled"),
    cancelReason: text(),
    /** Set with a cancel. A private learner's first cancel in a Jalali month is free, later ones charged. */
    cancelledBy: cancelledByEnum(),
    /** Set when Mona moves a session: where it was first scheduled. */
    movedFrom: timestamp({ withTimezone: true }),
    /** A make-up session can replace one that was cancelled. */
    replacesSessionId: uuid().references((): AnyPgColumn => sessions.id, { onDelete: "set null" }),
    heldAt: timestamp({ withTimezone: true }),
    /** Set when the teacher ends the class from the room: only the teacher may come back in. */
    roomEndedAt: timestamp({ withTimezone: true }),
    /** The session log, written by the teacher. Learners see `topics` only. */
    topics: text(),
    summary: text(),
    privateNote: text(),
    /** When the teacher last sent the after-class page; any later change clears it. */
    afterClassSentAt: timestamp({ withTimezone: true }),
    /** The path station this session teaches; set by the app from the class path. */
    pathStationId: uuid().references((): AnyPgColumn => classPathStations.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (t) => [
    check("sessions_time_check", sql`${t.endsAt} > ${t.startsAt}`),
    index().on(t.classId, t.startsAt),
    index().on(t.startsAt),
  ],
);

export const sessionParticipants = pgTable(
  "session_participants",
  {
    sessionId: uuid()
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    studentId: uuid()
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.studentId] })],
);

/** A learner's place in a class. Ending it keeps the row, so past learners stay listed. */
export const enrollments = pgTable(
  "enrollments",
  {
    id: id(),
    classId: uuid()
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    studentId: uuid()
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    status: enrollmentStatusEnum().notNull().default("active"),
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex("enrollments_one_active_index")
      .on(t.classId, t.studentId)
      .where(sql`${t.status} = 'active'`),
    index().on(t.studentId),
  ],
);

/**
 * Who attended a held session. `present` and `absent` are charged; `excused` is not (Mona's
 * "absent, not charged").
 */
export const attendance = pgTable(
  "attendance",
  {
    sessionId: uuid()
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    studentId: uuid()
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    status: attendanceStatusEnum().notNull(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.studentId] })],
);
