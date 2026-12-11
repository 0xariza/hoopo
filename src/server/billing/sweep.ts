import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { classes, enrollments, invoices, sessions, teachers } from "@/db/schema";
import { tehranDateKey } from "@/lib/format";
import { addDays } from "@/lib/schedule";
import { draftSessions } from "./invoices";
import { notifyIssued, notifyReminder } from "./notify";
import { listInvoiceRows } from "./reports";
import { getSettings } from "./settings";

/**
 * Drafts the invoice of every learner of a class paid per session once its last session is held
 * (nothing left scheduled), then sends due reminders. Runs daily from the host cron
 * (`runBillingSweepForAll`) and again when the teacher opens Finance, so the page is fresh. Safe
 * to repeat: a session is billed once and each reminder carries a key that is sent once. A learner
 * whose invoice was voided is left to the teacher to draft again.
 */
export async function runBillingSweep(teacherId: string, now = new Date()) {
  const pairs = await db
    .selectDistinct({ classId: classes.id, studentId: enrollments.studentId })
    .from(classes)
    .innerJoin(enrollments, eq(enrollments.classId, classes.id))
    .where(
      and(
        eq(classes.teacherId, teacherId),
        eq(classes.billing, "session"),
        sql`not exists (select 1 from ${sessions} s where s.class_id = ${classes.id}
          and s.status = 'scheduled')`,
        sql`not exists (select 1 from ${invoices} i where i.class_id = ${classes.id}
          and i.student_id = ${enrollments.studentId} and i.kind = 'sessions' and i.status = 'void')`,
      ),
    );
  const settings = await getSettings(db, teacherId);
  for (const p of pairs) {
    const id = await draftSessions(teacherId, p.classId, p.studentId, now);
    if (id && settings.autoIssue) await notifyIssued(id);
  }

  const today = tehranDateKey(now);
  for (const i of await listInvoiceRows(teacherId, now)) {
    if (i.status !== "issued" || i.left <= 0 || !i.dueOn) continue;
    if (today === addDays(i.dueOn, -2)) await notifyReminder(i.id, "before", "once");
    if (i.state === "overdue") {
      const week = Math.floor((Date.parse(today) - Date.parse(i.dueOn)) / (7 * 86_400_000));
      await notifyReminder(i.id, "overdue", String(week));
    }
  }
}

/** The daily job: the sweep for every teacher. One teacher's failure is logged; the rest still run. */
export async function runBillingSweepForAll(now = new Date()) {
  const all = await db.select({ id: teachers.id }).from(teachers);
  let failed = 0;
  for (const t of all) {
    try {
      await runBillingSweep(t.id, now);
    } catch (error) {
      failed++;
      console.error("billing sweep failed", t.id, error);
    }
  }
  return { teachers: all.length, failed };
}
