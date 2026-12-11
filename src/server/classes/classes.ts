import { and, asc, count, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  cefrLevelEnum,
  classPrices,
  classes,
  classSlots,
  enrollments,
  invoices,
  payments,
  receipts,
  sessions,
  studentCredits,
  students,
  teacherLearners,
} from "@/db/schema";
import { toLatinDigits } from "@/lib/format";
import {
  formatClock,
  nextDateOn,
  parseClock,
  sessionTimes,
  weekdayOf,
  WEEKDAYS,
  type Weekday,
} from "@/lib/schedule";
import {
  pathField,
  reassignSessions,
  setClassPath,
  type PathInput,
  type PathError,
} from "../paths/class-paths";
import { grantCredit } from "../billing/payments";
import { createCourseInvoice, switchBilling } from "../billing/invoices";
import { notifyIssued } from "../billing/notify";
import { findClash, isOverlapError, type ClashWith } from "./clash";

export const cefrLevels = cefrLevelEnum.enumValues;
export type CefrLevel = (typeof cefrLevels)[number];
export const SESSION_LENGTHS = [30, 45, 60, 75, 90, 120] as const;

type Db = typeof db;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Limits an enrollments query to places in this teacher's classes. */
const inTeachersClass = (teacherId: string) =>
  sql`exists (select 1 from ${classes} c where c.id = ${enrollments.classId} and c.teacher_id = ${teacherId})`;

/** Toman; 0 is a free class, but it has to be typed: a blank field is an error, not free. */
const money = z
  .string()
  .refine((v) => /\d/.test(toLatinDigits(v)), "price")
  .transform((v) => Number(toLatinDigits(v).replace(/[^\d]/g, "")))
  .pipe(z.number().int("price").min(0, "price").max(1_000_000_000, "price"));

const jsonArray = <T extends z.ZodType>(item: T, key: string) =>
  z
    .string()
    .transform((v, ctx) => {
      try {
        return JSON.parse(v || "[]");
      } catch {
        ctx.addIssue({ code: "custom", message: key });
        return z.NEVER;
      }
    })
    .pipe(z.array(item, key));

const slotSchema = z.object({
  weekday: z.number().int().min(0).max(6),
  time: z.string(),
});

/** Fields shared by "new class" and "edit class". Error keys map to `Admin.classes.errors`. */
const detailsShape = {
  nameFa: z.string().trim().min(2, "nameFa").max(80, "nameFa"),
  nameEn: z
    .string()
    .trim()
    .max(80, "nameEn")
    .transform((v) => v || null)
    .refine((v) => v === null || v.length >= 2, "nameEn"),
  level: z.enum(cefrLevels, "level"),
  price: money,
  billing: z.enum(["session", "course"], "billing"),
  description: z
    .string()
    .trim()
    .max(1000, "description")
    .transform((v) => v || null),
  isPublic: z.boolean(),
};

/** The schedule fields, shared by "new class" and "change the schedule". */
const scheduleShape = {
  sessionCount: z.coerce
    .number()
    .int("sessionCount")
    .min(1, "sessionCount")
    .max(60, "sessionCount"),
  sessionMinutes: z.coerce
    .number()
    .refine((n) => SESSION_LENGTHS.includes(n as 30), "sessionMinutes"),
  // Checked on the field so the error shows even when other fields fail too.
  slots: jsonArray(slotSchema, "slots").refine((a) => a.length > 0, "slots"),
  startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "startsOn"),
};

/** Parses the weekly times (one per day) and checks the first date falls on one of them. */
function checkSchedule(
  v: { slots: { weekday: number; time: string }[]; startsOn: string },
  ctx: z.RefinementCtx,
) {
  const slots: { weekday: Weekday; minutes: number }[] = [];
  for (const s of v.slots) {
    const minutes = parseClock(s.time);
    if (minutes === null) ctx.addIssue({ code: "custom", path: ["slots"], message: "slotTime" });
    else slots.push({ weekday: s.weekday as Weekday, minutes });
  }
  if (new Set(slots.map((s) => s.weekday)).size !== slots.length)
    ctx.addIssue({ code: "custom", path: ["slots"], message: "slotDay" });
  if (slots.length && !slots.some((s) => s.weekday === weekdayOf(v.startsOn)))
    ctx.addIssue({ code: "custom", path: ["startsOn"], message: "startsOnDay" });
  return slots.sort((a, b) => a.weekday - b.weekday);
}

export const newClassSchema = z
  .object({
    ...detailsShape,
    ...scheduleShape,
    type: z.enum(["private", "group"], "type"),
    studentIds: jsonArray(z.uuid(), "studentIds"),
    fromClassId: z.uuid().optional(),
    /** The class path from the wizard's path step; empty for no path. */
    path: z
      .string()
      .optional()
      .transform((v, ctx): PathInput | null => {
        if (!v) return null;
        const parsed = pathField.safeParse(v);
        if (parsed.success) return parsed.data;
        ctx.addIssue({ code: "custom", message: parsed.error.issues[0]?.message ?? "path" });
        return z.NEVER;
      }),
  })
  .transform((v, ctx) => {
    const slots = checkSchedule(v, ctx);
    if (v.type === "private" && v.studentIds.length > 1)
      ctx.addIssue({ code: "custom", path: ["studentIds"], message: "tooMany" });
    const group = v.type === "group";
    return {
      ...v,
      billing: group ? v.billing : ("session" as const),
      isPublic: group && v.isPublic,
      slots,
    };
  });

/** A new schedule for the sessions still to come; `startsOn` is the first day it applies. */
export const scheduleSchema = z
  .object(scheduleShape)
  .transform((v, ctx) => ({ ...v, slots: checkSchedule(v, ctx) }));

export type ScheduleInput = z.output<typeof scheduleSchema>;

export type NewClass = z.output<typeof newClassSchema>;

export const editClassSchema = z.object({
  ...detailsShape,
  type: z.enum(["private", "group"], "type"),
});

export type EditClass = z.output<typeof editClassSchema>;

export type CreateResult =
  | { ok: true; id: string }
  | { ok: false; error: "past" | "clash"; clash?: ClashWith }
  | { ok: false; error: "learner_unavailable" }
  | { ok: false; error: "path"; path: PathError };

class Refused extends Error {
  constructor(readonly result: Extract<CreateResult, { ok: false }>) {
    super(result.error);
  }
}

/**
 * Creates the class, its weekly slots, every session, and (optionally) its first learners, in one
 * transaction. Continuing from a finished class ends that class's places.
 */
export async function createClass(
  input: NewClass,
  teacherId: string,
  now = new Date(),
): Promise<CreateResult> {
  const times = sessionTimes({
    startsOn: input.startsOn,
    slots: input.slots,
    count: input.sessionCount,
    sessionMinutes: input.sessionMinutes,
  });
  if (times[0].startsAt <= now) return { ok: false, error: "past" };
  const clash = await findClash(teacherId, times);
  if (clash) return { ok: false, error: "clash", clash };

  try {
    const invoiceIds: string[] = [];
    const id = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(classes)
        .values({
          teacherId,
          nameFa: input.nameFa,
          nameEn: input.nameEn,
          level: input.level,
          type: input.type,
          billing: input.billing,
          sessionCount: input.sessionCount,
          sessionMinutes: input.sessionMinutes,
          startsOn: input.startsOn,
          priceToman: input.price,
          description: input.description,
          isPublic: input.isPublic,
        })
        .returning({ id: classes.id });
      await tx.insert(classSlots).values(
        input.slots.map((s) => ({
          classId: row.id,
          weekday: s.weekday,
          startTime: formatClock(s.minutes),
        })),
      );
      await tx.insert(sessions).values(times.map((t) => ({ ...t, teacherId, classId: row.id })));
      if (input.path) {
        const error = await setClassPath(tx, teacherId, row.id, input.path);
        if (error) throw new Refused({ ok: false, error: "path", path: error });
      }
      if (input.fromClassId) {
        await tx
          .update(enrollments)
          .set({ status: "ended", endedAt: now })
          .where(
            and(
              eq(enrollments.classId, input.fromClassId),
              eq(enrollments.status, "active"),
              inTeachersClass(teacherId),
              // Only a finished class hands its learners on.
              sql`not exists (select 1 from ${sessions} s where s.class_id = ${input.fromClassId} and s.status = 'scheduled')`,
            ),
          );
      }
      for (const studentId of input.studentIds) {
        const placed = await placeLearner(tx, teacherId, row.id, studentId, now);
        if (!placed.ok) throw new Refused({ ok: false, error: "learner_unavailable" });
        if (placed.invoiceId) invoiceIds.push(placed.invoiceId);
      }
      return row.id;
    });
    for (const invoiceId of invoiceIds) await notifyIssued(invoiceId);
    return { ok: true, id };
  } catch (e) {
    if (e instanceof Refused) return e.result;
    if (isOverlapError(e)) return { ok: false, error: "clash" };
    throw e;
  }
}

export type PlaceResult =
  | { ok: true; invoiceId: string | null }
  | { ok: false; error: "full" | "already" | "unavailable" | "finished" };

/**
 * Gives a learner a seat in one of this teacher's classes. The class row is locked, so two people
 * can't take the last seat at once. The learner must be the teacher's; a lead becomes active, and
 * learners who left can't be placed.
 */
export async function placeLearner(
  tx: Tx,
  teacherId: string,
  classId: string,
  studentId: string,
  now = new Date(),
): Promise<PlaceResult> {
  const [cls] = await tx
    .select({
      archivedAt: classes.archivedAt,
      type: classes.type,
      billing: classes.billing,
      fee: classes.priceToman,
    })
    .from(classes)
    .where(and(eq(classes.id, classId), eq(classes.teacherId, teacherId)))
    .for("update");
  if (!cls || cls.archivedAt) return { ok: false, error: "finished" };
  const [open] = await tx
    .select({ n: count() })
    .from(sessions)
    .where(and(eq(sessions.classId, classId), eq(sessions.status, "scheduled")));
  if (open.n === 0) return { ok: false, error: "finished" };

  const mine = and(
    eq(teacherLearners.teacherId, teacherId),
    eq(teacherLearners.studentId, studentId),
  );
  const [learner] = await tx
    .select({ status: teacherLearners.status })
    .from(teacherLearners)
    .where(mine);
  if (!learner || learner.status === "left") return { ok: false, error: "unavailable" };

  const [taken] = await tx
    .select({ n: count() })
    .from(enrollments)
    .where(and(eq(enrollments.classId, classId), eq(enrollments.status, "active")));
  const [already] = await tx
    .select({ id: enrollments.id })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.classId, classId),
        eq(enrollments.studentId, studentId),
        eq(enrollments.status, "active"),
      ),
    );
  if (already) return { ok: false, error: "already" };
  if (cls.type === "private" && taken.n >= 1) return { ok: false, error: "full" };

  await tx.insert(enrollments).values({ classId, studentId, startedAt: now });
  if (learner.status === "lead") {
    await tx
      .update(teacherLearners)
      .set({
        status: "active",
        startedAt: sql`coalesce(${teacherLearners.startedAt}, ${now.toISOString()}::timestamptz)`,
      })
      .where(mine);
  }
  // A whole-course fee is issued the moment the learner takes a seat.
  const invoiceId =
    cls.billing === "course"
      ? await createCourseInvoice(tx, teacherId, classId, studentId, cls.fee, now)
      : null;
  return { ok: true, invoiceId };
}

export async function enroll(
  teacherId: string,
  classId: string,
  studentId: string,
): Promise<PlaceResult> {
  const placed = await db.transaction((tx) => placeLearner(tx, teacherId, classId, studentId));
  if (placed.ok && placed.invoiceId) await notifyIssued(placed.invoiceId);
  return placed;
}

export async function endEnrollment(
  teacherId: string,
  classId: string,
  studentId: string,
  now = new Date(),
) {
  const rows = await db
    .update(enrollments)
    .set({ status: "ended", endedAt: now })
    .where(
      and(
        eq(enrollments.classId, classId),
        eq(enrollments.studentId, studentId),
        eq(enrollments.status, "active"),
        inTeachersClass(teacherId),
      ),
    )
    .returning({ id: enrollments.id });
  return rows.length > 0;
}

class MoveRefused extends Error {
  constructor(readonly error: Exclude<PlaceResult, { ok: true }>["error"] | "not_enrolled") {
    super(error);
  }
}

/** Ends the place in one class and gives a seat in another, or neither. */
export async function moveLearner(
  teacherId: string,
  fromClassId: string,
  toClassId: string,
  studentId: string,
  now = new Date(),
  /** Toman credited for sessions paid in the old class; it comes off the new class's invoice. */
  credit = 0,
): Promise<{ ok: true } | { ok: false; error: MoveRefused["error"] }> {
  try {
    const invoiceId = await db.transaction(async (tx) => {
      const ended = await tx
        .update(enrollments)
        .set({ status: "ended", endedAt: now })
        .where(
          and(
            eq(enrollments.classId, fromClassId),
            eq(enrollments.studentId, studentId),
            eq(enrollments.status, "active"),
            inTeachersClass(teacherId),
          ),
        )
        .returning({ id: enrollments.id });
      if (!ended.length) throw new MoveRefused("not_enrolled");
      await grantCredit(tx, teacherId, studentId, credit, "move");
      const placed = await placeLearner(tx, teacherId, toClassId, studentId, now);
      if (!placed.ok) throw new MoveRefused(placed.error);
      return placed.invoiceId;
    });
    if (invoiceId) await notifyIssued(invoiceId);
    return { ok: true };
  } catch (e) {
    if (e instanceof MoveRefused) return { ok: false, error: e.error };
    throw e;
  }
}

/**
 * Edits what can change after creation, type and billing included. A private class keeps at most
 * one learner and is paid per session. A new payment method moves the class's invoices over
 * (`switchBilling`); a new price replaces any dated price changes, so it applies to every session
 * not invoiced yet. Issued invoices keep their amounts.
 * shortcut: type and billing change even after invoices (temporary, while data is repaired); bring
 * back a lock once the data is clean.
 */
export async function updateClass(
  teacherId: string,
  id: string,
  input: EditClass,
  now = new Date(),
): Promise<{ ok: true } | { ok: false; error: "not_found" | "tooMany" }> {
  const result = await db.transaction(async (tx) => {
    const [cls] = await tx
      .select({ price: classes.priceToman, billing: classes.billing })
      .from(classes)
      .where(and(eq(classes.id, id), eq(classes.teacherId, teacherId)))
      .for("update");
    if (!cls) return { ok: false as const, error: "not_found" as const };
    const group = input.type === "group";
    const billing = group ? input.billing : "session";
    if (!group) {
      const [taken] = await tx
        .select({ n: count() })
        .from(enrollments)
        .where(and(eq(enrollments.classId, id), eq(enrollments.status, "active")));
      if (taken.n > 1) return { ok: false as const, error: "tooMany" as const };
    }
    await tx
      .update(classes)
      .set({
        nameFa: input.nameFa,
        nameEn: input.nameEn,
        level: input.level,
        type: input.type,
        billing,
        priceToman: input.price,
        description: input.description,
        isPublic: group && input.isPublic,
      })
      .where(eq(classes.id, id));
    if (input.price !== cls.price) await tx.delete(classPrices).where(eq(classPrices.classId, id));
    const issued =
      billing === cls.billing
        ? []
        : await switchBilling(tx, teacherId, id, billing, input.price, now);
    return { ok: true as const, issued };
  });
  if (!result.ok) return result;
  for (const invoiceId of result.issued) await notifyIssued(invoiceId);
  return { ok: true };
}

/** Archiving hides a class. Only possible once nobody is in it. */
export async function archiveClass(
  teacherId: string,
  id: string,
  now = new Date(),
): Promise<boolean> {
  const rows = await db
    .update(classes)
    .set({ archivedAt: now })
    .where(
      and(
        eq(classes.id, id),
        eq(classes.teacherId, teacherId),
        isNull(classes.archivedAt),
        sql`not exists (select 1 from ${enrollments} e where e.class_id = ${classes.id} and e.status = 'active')`,
      ),
    )
    .returning({ id: classes.id });
  return rows.length > 0;
}

export type RescheduleResult =
  | { ok: true }
  | { ok: false; error: "not_found" | "past" }
  | { ok: false; error: "clash"; clash?: ClashWith }
  /** Fewer sessions than already held, cancelled or under way. */
  | { ok: false; error: "too_few"; min: number };

/**
 * Applies a new schedule to the class sessions still to come: they are replaced by sessions on the
 * new days, times and length from `startsOn`, up to the new total. Held, cancelled and started
 * sessions (and make-ups) stay as they are. Then the path is re-assigned.
 */
export async function rescheduleClass(
  teacherId: string,
  id: string,
  input: ScheduleInput,
  now = new Date(),
): Promise<RescheduleResult> {
  const [cls] = await db
    .select({ id: classes.id })
    .from(classes)
    .where(and(eq(classes.id, id), eq(classes.teacherId, teacherId), isNull(classes.archivedAt)));
  if (!cls) return { ok: false, error: "not_found" };
  const list = await db
    .select({ id: sessions.id, status: sessions.status, startsAt: sessions.startsAt })
    .from(sessions)
    .where(and(eq(sessions.classId, id), eq(sessions.kind, "class")));
  // shortcut: a moved session or a "don't charge" mark on a replaced session is dropped with it.
  const replaced = list
    .filter((s) => s.status === "scheduled" && s.startsAt > now)
    .map((s) => s.id);
  const kept = list.length - replaced.length;
  if (input.sessionCount < kept) return { ok: false, error: "too_few", min: kept };

  const times = sessionTimes({
    startsOn: input.startsOn,
    slots: input.slots,
    count: input.sessionCount - kept,
    sessionMinutes: input.sessionMinutes,
  });
  if (times.length && times[0].startsAt <= now) return { ok: false, error: "past" };
  const clash = await findClash(teacherId, times, { except: replaced });
  if (clash) return { ok: false, error: "clash", clash };

  try {
    return await db.transaction(async (tx) => {
      const [locked] = await tx
        .select({ id: classes.id })
        .from(classes)
        .where(eq(classes.id, id))
        .for("update");
      if (!locked) return { ok: false as const, error: "not_found" as const };
      if (replaced.length)
        await tx
          .delete(sessions)
          .where(and(inArray(sessions.id, replaced), eq(sessions.status, "scheduled")));
      if (times.length)
        await tx.insert(sessions).values(times.map((t) => ({ ...t, teacherId, classId: id })));
      await tx
        .update(classes)
        .set({
          sessionCount: input.sessionCount,
          sessionMinutes: input.sessionMinutes,
          // The class's first day moves only while none of it has happened yet.
          ...(kept === 0 && { startsOn: input.startsOn }),
        })
        .where(eq(classes.id, id));
      await tx.delete(classSlots).where(eq(classSlots.classId, id));
      await tx.insert(classSlots).values(
        input.slots.map((s) => ({
          classId: id,
          weekday: s.weekday,
          startTime: formatClock(s.minutes),
        })),
      );
      await reassignSessions(tx, id);
      return { ok: true as const };
    });
  } catch (e) {
    if (isOverlapError(e)) return { ok: false, error: "clash" };
    throw e;
  }
}

/**
 * Deletes a class that has no history yet: no session held or started, no invoice. Its sessions,
 * places and path go with it. A class with history can only be archived.
 */
export async function deleteClass(
  teacherId: string,
  id: string,
  now = new Date(),
  /** shortcut: temporary data-repair tool, deletes even a class with history; remove once data is clean. */
  force = false,
): Promise<{ ok: true } | { ok: false; error: "not_found" | "has_history" }> {
  return db.transaction(async (tx) => {
    const [cls] = await tx
      .select({
        history: sql<boolean>`exists (select 1 from ${sessions} s where s.class_id = ${id}
            and (s.status = 'held' or (s.status = 'scheduled' and s.starts_at <= ${now.toISOString()}::timestamptz)))
          or exists (select 1 from ${invoices} i where i.class_id = ${id})`,
      })
      .from(classes)
      .where(and(eq(classes.id, id), eq(classes.teacherId, teacherId)))
      .for("update");
    if (!cls) return { ok: false, error: "not_found" };
    if (cls.history && !force) return { ok: false, error: "has_history" };
    // Invoices, their payments and receipts don't cascade. Credit spent on them goes back to the
    // learner; an overpayment stays (its money wasn't for this class) and just loses the link.
    const billed = tx.select({ id: invoices.id }).from(invoices).where(eq(invoices.classId, id));
    await tx
      .delete(studentCredits)
      .where(and(inArray(studentCredits.invoiceId, billed), eq(studentCredits.reason, "applied")));
    await tx.delete(receipts).where(inArray(receipts.invoiceId, billed));
    await tx.delete(payments).where(inArray(payments.invoiceId, billed));
    await tx.delete(invoices).where(eq(invoices.classId, id));
    await tx.delete(classes).where(eq(classes.id, id));
    return { ok: true };
  });
}

export type ClassState = "open" | "full" | "finished" | "archived";

export type ClassCard = {
  id: string;
  nameFa: string;
  nameEn: string | null;
  level: CefrLevel;
  type: "private" | "group";
  billing: "session" | "course";
  taken: number;
  isPublic: boolean;
  state: ClassState;
  slots: { weekday: Weekday; minutes: number }[];
  /** Active learners. */
  learnerIds: string[];
};

/** Only a private class fills up: a group takes any number of learners. */
export function stateOf(c: {
  archivedAt: Date | null;
  scheduled: number;
  taken: number;
  type: "private" | "group";
}): ClassState {
  if (c.archivedAt) return "archived";
  if (c.scheduled === 0) return "finished";
  return c.type === "private" && c.taken >= 1 ? "full" : "open";
}

/** Every class of this teacher with its seats and state, newest first. */
export async function listClasses(teacherId: string): Promise<ClassCard[]> {
  const rows = await db
    .select({
      id: classes.id,
      nameFa: classes.nameFa,
      nameEn: classes.nameEn,
      level: classes.level,
      type: classes.type,
      billing: classes.billing,
      isPublic: classes.isPublic,
      archivedAt: classes.archivedAt,
      // Qualified by hand: Drizzle leaves columns unqualified in single-table selects.
      scheduled: sql<number>`(select count(*)::int from ${sessions} s where s.class_id = "classes"."id" and s.status = 'scheduled')`,
    })
    .from(classes)
    .where(eq(classes.teacherId, teacherId))
    .orderBy(sql`${classes.createdAt} desc`);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [slotRows, people] = await Promise.all([
    db
      .select()
      .from(classSlots)
      .where(inArray(classSlots.classId, ids))
      .orderBy(asc(classSlots.weekday)),
    db
      .select({ classId: enrollments.classId, studentId: enrollments.studentId })
      .from(enrollments)
      .innerJoin(students, eq(students.id, enrollments.studentId))
      .where(and(inArray(enrollments.classId, ids), eq(enrollments.status, "active"))),
  ]);
  return rows.map(({ archivedAt, scheduled, ...r }) => {
    const mine = people.filter((p) => p.classId === r.id);
    return {
      ...r,
      taken: mine.length,
      state: stateOf({ archivedAt, scheduled, taken: mine.length, type: r.type }),
      slots: slotRows
        .filter((s) => s.classId === r.id)
        .map((s) => ({
          weekday: s.weekday as Weekday,
          minutes: parseClock(s.startTime.slice(0, 5))!,
        })),
      learnerIds: mine.map((p) => p.studentId),
    };
  });
}

/** Learners the teacher can add to a class: all of theirs except those who left. */
export async function listCandidates(teacherId: string) {
  return db
    .select({
      id: students.id,
      fullNameFa: students.fullNameFa,
      fullNameEn: students.fullNameEn,
      phone: students.phone,
      status: teacherLearners.status,
    })
    .from(teacherLearners)
    .innerJoin(students, eq(students.id, teacherLearners.studentId))
    .where(and(eq(teacherLearners.teacherId, teacherId), ne(teacherLearners.status, "left")))
    .orderBy(asc(students.fullNameFa));
}

export type ClassDefaults = Omit<NewClass, "price" | "fromClassId" | "path"> & {
  price: number;
  fromClassId: string;
};

/**
 * Prefill for "continue with next course": one level up, same learners and weekly times, starting
 * on the first class day after the last session. Only once every session is over.
 */
export async function nextCourseDefaults(
  teacherId: string,
  id: string,
  today: string,
): Promise<ClassDefaults | null> {
  const [cls] = await db
    .select()
    .from(classes)
    .where(and(eq(classes.id, id), eq(classes.teacherId, teacherId)));
  if (!cls || cls.archivedAt) return null;
  const [state] = await db
    .select({
      scheduled: sql<number>`count(*) filter (where ${sessions.status} = 'scheduled')::int`,
      last: sql<string | null>`max((${sessions.startsAt} at time zone 'Asia/Tehran')::date)::text`,
    })
    .from(sessions)
    .where(eq(sessions.classId, id));
  if (state.scheduled > 0 || !state.last) return null;
  const [slotRows, people] = await Promise.all([
    db.select().from(classSlots).where(eq(classSlots.classId, id)).orderBy(asc(classSlots.weekday)),
    db
      .select({ id: enrollments.studentId })
      .from(enrollments)
      .where(and(eq(enrollments.classId, id), eq(enrollments.status, "active"))),
  ]);
  const slots = slotRows.map((s) => ({
    weekday: s.weekday as Weekday,
    minutes: parseClock(s.startTime.slice(0, 5))!,
  }));
  const weekdays = slots.map((s) => s.weekday);
  const after = state.last > today ? state.last : today;
  const level = cefrLevels[Math.min(cefrLevels.indexOf(cls.level) + 1, cefrLevels.length - 1)];
  return {
    fromClassId: id,
    nameFa: cls.nameFa,
    nameEn: cls.nameEn,
    level,
    type: cls.type,
    billing: cls.billing,
    sessionCount: cls.sessionCount,
    sessionMinutes: cls.sessionMinutes,
    slots,
    startsOn: nextDateOn(after, weekdays.length ? weekdays : WEEKDAYS),
    price: cls.priceToman,
    description: cls.description,
    isPublic: cls.isPublic,
    studentIds: people.map((p) => p.id),
  };
}

/** A teacher's public group classes that still have sessions ahead, for their page. */
export async function listFormingGroups(teacherId: string) {
  const cards = await listClasses(teacherId);
  const forming = cards.filter((c) => c.type === "group" && c.isPublic && c.state === "open");
  if (forming.length === 0) return [];
  const starts = await db
    .select({ id: classes.id, startsOn: classes.startsOn })
    .from(classes)
    .where(
      inArray(
        classes.id,
        forming.map((c) => c.id),
      ),
    );
  return forming.map((c) => ({
    id: c.id,
    nameFa: c.nameFa,
    nameEn: c.nameEn,
    level: c.level,
    slots: c.slots,
    startsOn: starts.find((s) => s.id === c.id)!.startsOn,
  }));
}
