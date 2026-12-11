import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { classes, enrollments, sessions, teachers } from "@/db/schema";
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
 * to repeat: a class is swept once up to its last session (`billedThrough`), so an invoice the
 * teacher deleted is theirs to make again; each reminder carries a key that is sent once.
 */
export async function runBillingSweep(teacherId: string, now = new Date()) {
  const last = sql`(select max(s.starts_at) from ${sessions} s where s.class_id = ${classes.id})`;
  const done = await db
    .select({ id: classes.id })
    .from(classes)
    .where(
      and(
        eq(classes.teacherId, teacherId),
        eq(classes.billing, "session"),
        sql`not exists (select 1 from ${sessions} s where s.class_id = ${classes.id}
          and s.status = 'scheduled')`,
        sql`${last} > coalesce(${classes.billedThrough}, '-infinity'::timestamptz)`,
      ),
    );
  const settings = await getSettings(db, teacherId);
  for (const c of done) {
    const learners = await db
      .selectDistinct({ studentId: enrollments.studentId })
      .from(enrollments)
      .where(eq(enrollments.classId, c.id));
    for (const l of learners) {
      const id = await draftSessions(teacherId, c.id, l.studentId, now);
      if (id && settings.autoIssue) await notifyIssued(id);
    }
    await db.update(classes).set({ billedThrough: last }).where(eq(classes.id, c.id));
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
