import { randomBytes } from "node:crypto";
import { and, asc, eq, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type Db } from "@/db";
import {
  attendance,
  billedSessions,
  billingExemptions,
  classPrices,
  classes,
  enrollments,
  invoiceLines,
  invoices,
  payments,
  receipts,
  sessionParticipants,
  sessions,
  studentCredits,
} from "@/db/schema";
import { tehranDateKey } from "@/lib/format";
import { freeLearnerCancels } from "@/lib/learner-cancels";
import { addDays } from "@/lib/schedule";
import { priceOn } from "./pricing";
import { getSettings } from "./settings";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const newCode = () => randomBytes(6).toString("base64url");

/** The signed sum of an invoice's lines. */
export async function invoiceTotal(exec: Pick<Db, "select">, invoiceId: string): Promise<number> {
  const [row] = await exec
    .select({ n: sql<string>`coalesce(sum(${invoiceLines.amountToman}), 0)` })
    .from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, invoiceId));
  return Number(row.n);
}

export async function creditBalance(exec: Pick<Db, "select">, studentId: string): Promise<number> {
  const [row] = await exec
    .select({ n: sql<string>`coalesce(sum(${studentCredits.amountToman}), 0)` })
    .from(studentCredits)
    .where(eq(studentCredits.studentId, studentId));
  return Number(row.n);
}

/** Spends the learner's credit on the invoice, never more than it costs. */
async function applyCredit(tx: Tx, teacherId: string, studentId: string, invoiceId: string) {
  const take = Math.min(await creditBalance(tx, studentId), await invoiceTotal(tx, invoiceId));
  if (take <= 0) return;
  await tx
    .insert(invoiceLines)
    .values({ invoiceId, kind: "credit", description: "", amountToman: -take });
  await tx
    .insert(studentCredits)
    .values({ teacherId, studentId, amountToman: -take, reason: "applied", invoiceId });
}

export type Chargeable = { id: string; startsAt: Date };

/**
 * Held sessions this learner can still be billed for: theirs (enrolled then, or a make-up they were in), not excused, not exempted, not billed.
 * Sessions the learner cancelled count too, except the first of each Jalali month (free);
 * teacher cancels never do.
 */
export async function chargeableSessions(
  exec: Pick<Db, "select">,
  classId: string,
  studentId: string,
): Promise<Chargeable[]> {
  const rows = await exec
    .select({ id: sessions.id, startsAt: sessions.startsAt })
    .from(sessions)
    .where(
      and(
        eq(sessions.classId, classId),
        or(
          eq(sessions.status, "held"),
          and(eq(sessions.status, "cancelled"), eq(sessions.cancelledBy, "learner")),
        ),
        sql`(
          (${sessions.kind} = 'class' and exists (select 1 from ${enrollments} e
            where e.class_id = ${sessions.classId} and e.student_id = ${studentId}
              and e.started_at <= ${sessions.startsAt}
              and (e.ended_at is null or e.ended_at >= ${sessions.startsAt})))
          or (${sessions.kind} = 'makeup' and exists (select 1 from ${sessionParticipants} p
            where p.session_id = ${sessions.id} and p.student_id = ${studentId}))
        )`,
        sql`not exists (select 1 from ${attendance} a where a.session_id = ${sessions.id}
          and a.student_id = ${studentId} and a.status = 'excused')`,
        sql`not exists (select 1 from ${billingExemptions} x where x.session_id = ${sessions.id}
          and x.student_id = ${studentId})`,
        sql`not exists (select 1 from ${billedSessions} b where b.session_id = ${sessions.id}
          and b.student_id = ${studentId})`,
      ),
    )
    .orderBy(asc(sessions.startsAt));
  const cancels = await exec
    .select({
      id: sessions.id,
      startsAt: sessions.startsAt,
      status: sessions.status,
      cancelledBy: sessions.cancelledBy,
    })
    .from(sessions)
    .where(and(eq(sessions.classId, classId), eq(sessions.cancelledBy, "learner")));
  const free = freeLearnerCancels(cancels);
  return rows.filter((s) => !free.has(s.id));
}

async function priceChanges(exec: Pick<Db, "select">, classId: string) {
  return exec
    .select({ effectiveFrom: classPrices.effectiveFrom, priceToman: classPrices.priceToman })
    .from(classPrices)
    .where(eq(classPrices.classId, classId));
}

/**
 * A learner's invoice for a class paid per session: one line per held session not billed yet, at
 * the price of that day, less any credit. Drafted once the class's last session is held (the
 * daily sweep), or earlier by the teacher, e.g. for a learner who left. Null when the class isn't
 * paid per session or there is nothing to bill (a free class included).
 */
export async function draftSessions(
  teacherId: string,
  classId: string,
  studentId: string,
  now = new Date(),
): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [cls] = await tx
      .select({ price: classes.priceToman, billing: classes.billing })
      .from(classes)
      .where(and(eq(classes.id, classId), eq(classes.teacherId, teacherId)))
      .for("update");
    if (!cls || cls.billing !== "session") return null;
    const charge = await chargeableSessions(tx, classId, studentId);
    const changes = await priceChanges(tx, classId);
    const lines = charge.map((s) => ({
      kind: "session" as const,
      description: tehranDateKey(s.startsAt),
      sessionId: s.id,
      amountToman: priceOn(cls.price, changes, tehranDateKey(s.startsAt)),
    }));
    if (!lines.some((l) => l.amountToman > 0)) return null;

    const [inv] = await tx
      .insert(invoices)
      .values({ teacherId, studentId, classId, kind: "sessions", shortCode: newCode() })
      .returning({ id: invoices.id });
    await tx.insert(invoiceLines).values(lines.map((l) => ({ ...l, invoiceId: inv.id })));
    await tx
      .insert(billedSessions)
      .values(charge.map((s) => ({ sessionId: s.id, studentId, invoiceId: inv.id })));
    await applyCredit(tx, teacherId, studentId, inv.id);
    if ((await getSettings(tx, teacherId)).autoIssue) await issueIn(tx, teacherId, inv.id, now);
    return inv.id;
  });
}

/** A whole-course fee, issued the moment the learner joins. Null if they already have one, or the class is free. */
export async function createCourseInvoice(
  tx: Tx,
  teacherId: string,
  classId: string,
  studentId: string,
  fee: number,
  now: Date,
): Promise<string | null> {
  if (fee <= 0) return null;
  const [taken] = await tx
    .select({ id: invoices.id })
    .from(invoices)
    .where(
      and(
        eq(invoices.studentId, studentId),
        eq(invoices.classId, classId),
        eq(invoices.kind, "course"),
        ne(invoices.status, "void"),
      ),
    );
  if (taken) return null;
  const [inv] = await tx
    .insert(invoices)
    .values({ teacherId, studentId, classId, kind: "course", shortCode: newCode() })
    .returning({ id: invoices.id });
  await tx
    .insert(invoiceLines)
    .values({ invoiceId: inv.id, kind: "course_fee", description: "", amountToman: fee });
  await applyCredit(tx, teacherId, studentId, inv.id);
  await issueIn(tx, teacherId, inv.id, now);
  return inv.id;
}

async function issueIn(tx: Tx, teacherId: string, invoiceId: string, now: Date) {
  const { dueDays } = await getSettings(tx, teacherId);
  const rows = await tx
    .update(invoices)
    .set({
      status: "issued",
      issuedAt: now,
      dueOn: addDays(tehranDateKey(now), dueDays),
    })
    .where(
      and(
        eq(invoices.id, invoiceId),
        eq(invoices.teacherId, teacherId),
        eq(invoices.status, "draft"),
      ),
    )
    .returning({ id: invoices.id });
  return rows.length > 0;
}

/** Makes a draft visible to the learner and starts its due-date clock. */
export function issueInvoices(teacherId: string, ids: string[], now = new Date()) {
  return db.transaction(async (tx) => {
    const issued: string[] = [];
    for (const id of ids) if (await issueIn(tx, teacherId, id, now)) issued.push(id);
    return issued;
  });
}

export type DeleteError = "not_found" | "has_payments" | "has_receipt";

/**
 * Deletes an invoice for good: its sessions can be invoiced again and the credit it spent comes
 * back. One with payments, or a receipt waiting for review, can't be deleted.
 */
export async function deleteInvoice(
  teacherId: string,
  invoiceId: string,
): Promise<{ ok: true } | { ok: false; error: DeleteError }> {
  return db.transaction(async (tx) => {
    const [inv] = await tx
      .select({ id: invoices.id })
      .from(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.teacherId, teacherId)))
      .for("update");
    if (!inv) return { ok: false, error: "not_found" };
    const [paid] = await tx
      .select({ n: sql<string>`count(*)` })
      .from(payments)
      .where(eq(payments.invoiceId, invoiceId));
    if (Number(paid.n) > 0) return { ok: false, error: "has_payments" };
    return (await deleteIn(tx, invoiceId)) ? { ok: true } : { ok: false, error: "has_receipt" };
  });
}

/**
 * Deletes an invoice that has no payments, with its rejected receipts; the credit it spent goes
 * back (its "applied" rows go). False, and nothing changes, while a receipt is pending.
 */
async function deleteIn(tx: Tx, invoiceId: string): Promise<boolean> {
  const [pending] = await tx
    .select({ id: receipts.id })
    .from(receipts)
    .where(and(eq(receipts.invoiceId, invoiceId), eq(receipts.status, "pending")));
  if (pending) return false;
  await tx.delete(receipts).where(eq(receipts.invoiceId, invoiceId));
  await tx
    .delete(studentCredits)
    .where(and(eq(studentCredits.invoiceId, invoiceId), eq(studentCredits.reason, "applied")));
  // Lines and billed sessions go with it (cascade); other credit rows keep, unlinked.
  await tx.delete(invoices).where(eq(invoices.id, invoiceId));
  return true;
}

/**
 * A class's payment method changed. To per session: each live course invoice is deleted and what
 * was paid on it becomes the learner's credit, so it comes off their sessions invoice. To whole
 * course: each active learner gets the course fee (sessions already invoiced stay invoiced).
 * Returns the course invoices it issued, to text after the transaction.
 */
export async function switchBilling(
  tx: Tx,
  teacherId: string,
  classId: string,
  billing: "session" | "course",
  fee: number,
  now: Date,
): Promise<string[]> {
  if (billing === "course") {
    const active = await tx
      .select({ studentId: enrollments.studentId })
      .from(enrollments)
      .where(and(eq(enrollments.classId, classId), eq(enrollments.status, "active")));
    const issued: string[] = [];
    for (const e of active) {
      const id = await createCourseInvoice(tx, teacherId, classId, e.studentId, fee, now);
      if (id) issued.push(id);
    }
    return issued;
  }
  const live = await tx
    .select({ id: invoices.id, studentId: invoices.studentId })
    .from(invoices)
    .where(
      and(eq(invoices.classId, classId), eq(invoices.kind, "course"), ne(invoices.status, "void")),
    );
  for (const inv of live) {
    const moved = await tx
      .update(payments)
      .set({ invoiceId: null })
      .where(eq(payments.invoiceId, inv.id))
      .returning({ amount: payments.amountToman });
    const paid = moved.reduce((n, p) => n + p.amount, 0);
    if (paid > 0)
      await tx.insert(studentCredits).values({
        teacherId,
        studentId: inv.studentId,
        amountToman: paid,
        reason: "overpayment",
        invoiceId: inv.id,
      });
    if (await deleteIn(tx, inv.id)) continue;
    // A receipt under review keeps the invoice, voided, for the teacher to approve or reject.
    await tx
      .delete(studentCredits)
      .where(and(eq(studentCredits.invoiceId, inv.id), eq(studentCredits.reason, "applied")));
    await tx.update(invoices).set({ status: "void" }).where(eq(invoices.id, inv.id));
  }
  return [];
}

export const adjustmentSchema = z.object({
  invoiceId: z.string().uuid(),
  description: z.string().trim().min(1, "required").max(120),
  /** Negative = discount. */
  amount: z
    .number("amount")
    .int("amount")
    .refine((n) => n !== 0, "amount"),
});

export type EditError = "not_found" | "locked";

/** Draft and issued invoices can still change; the learner sees an issued one change. */
async function editable(tx: Tx, teacherId: string, invoiceId: string) {
  const [inv] = await tx
    .select({ status: invoices.status, studentId: invoices.studentId, classId: invoices.classId })
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.teacherId, teacherId)))
    .for("update");
  return inv;
}

export async function addAdjustment(
  teacherId: string,
  input: z.infer<typeof adjustmentSchema>,
): Promise<{ ok: true } | { ok: false; error: EditError }> {
  return db.transaction(async (tx) => {
    const inv = await editable(tx, teacherId, input.invoiceId);
    if (!inv) return { ok: false, error: "not_found" };
    if (inv.status === "void") return { ok: false, error: "locked" };
    await tx.insert(invoiceLines).values({
      invoiceId: input.invoiceId,
      kind: "adjustment",
      description: input.description,
      amountToman: input.amount,
    });
    return { ok: true };
  });
}

export async function removeAdjustment(
  teacherId: string,
  invoiceId: string,
  lineId: string,
): Promise<{ ok: true } | { ok: false; error: EditError }> {
  return db.transaction(async (tx) => {
    const inv = await editable(tx, teacherId, invoiceId);
    if (!inv) return { ok: false, error: "not_found" };
    if (inv.status === "void") return { ok: false, error: "locked" };
    await tx
      .delete(invoiceLines)
      .where(
        and(
          eq(invoiceLines.id, lineId),
          eq(invoiceLines.invoiceId, invoiceId),
          eq(invoiceLines.kind, "adjustment"),
        ),
      );
    return { ok: true };
  });
}

/**
 * "Don't charge this session" on a per-session invoice, or undo it. Charging it again only works while
 * the session is still billable (not billed elsewhere meanwhile).
 */
export async function setExempt(
  teacherId: string,
  invoiceId: string,
  sessionId: string,
  exempt: boolean,
): Promise<{ ok: true } | { ok: false; error: EditError }> {
  return db.transaction(async (tx) => {
    const inv = await editable(tx, teacherId, invoiceId);
    if (!inv) return { ok: false, error: "not_found" };
    if (inv.status === "void") return { ok: false, error: "locked" };
    const key = { sessionId, studentId: inv.studentId };
    if (exempt) {
      await tx.insert(billingExemptions).values(key).onConflictDoNothing();
      await tx
        .delete(invoiceLines)
        .where(and(eq(invoiceLines.invoiceId, invoiceId), eq(invoiceLines.sessionId, sessionId)));
      await tx
        .delete(billedSessions)
        .where(
          and(eq(billedSessions.sessionId, sessionId), eq(billedSessions.studentId, inv.studentId)),
        );
      return { ok: true };
    }
    await tx
      .delete(billingExemptions)
      .where(
        and(
          eq(billingExemptions.sessionId, sessionId),
          eq(billingExemptions.studentId, inv.studentId),
        ),
      );
    const [cls] = await tx
      .select({ price: classes.priceToman })
      .from(classes)
      .where(eq(classes.id, inv.classId));
    const [session] = await tx
      .select({ startsAt: sessions.startsAt })
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), eq(sessions.classId, inv.classId)));
    if (!session) return { ok: false, error: "not_found" };
    const taken = await tx
      .insert(billedSessions)
      .values({ ...key, invoiceId })
      .onConflictDoNothing()
      .returning({ id: billedSessions.sessionId });
    if (!taken.length) return { ok: false, error: "locked" };
    const changes = await priceChanges(tx, inv.classId);
    await tx.insert(invoiceLines).values({
      invoiceId,
      kind: "session",
      description: tehranDateKey(session.startsAt),
      sessionId,
      amountToman: priceOn(cls.price, changes, tehranDateKey(session.startsAt)),
    });
    return { ok: true };
  });
}
