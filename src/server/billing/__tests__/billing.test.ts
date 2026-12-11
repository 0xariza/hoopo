import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asc, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import {
  attendance,
  billedSessions,
  classPrices,
  enrollments,
  files,
  invoices,
  payments,
  receipts,
  sessions,
  smsMessages,
  studentCredits,
  students,
  teacherLearners,
} from "@/db/schema";
import { fromTehranTime } from "@/lib/format";
import { createClass, moveLearner, newClassSchema, updateClass } from "@/server/classes/classes";
import { cancelSession, markHeld } from "@/server/classes/sessions";
import { createTeacher, createUser, resetDb } from "@/test/factories";
import {
  addAdjustment,
  chargeableSessions,
  creditBalance,
  draftSessions,
  issueInvoices,
  setExempt,
  deleteInvoice,
} from "../invoices";
import { invoiceDetail } from "../detail";
import {
  approveReceipt,
  moveCreditProposal,
  recordPayment,
  rejectReceipt,
  submitReceipt,
} from "../payments";
import { listInvoiceRows } from "../reports";
import { runBillingSweep, runBillingSweepForAll } from "../sweep";

beforeAll(async () => {
  process.env.UPLOAD_DIR = await mkdtemp(join(tmpdir(), "hoopo-uploads-"));
});

const created = fromTehranTime("2026-10-14", "12:00");
const later = fromTehranTime("2026-12-01", "10:00");
let teacherId: string;

beforeEach(async () => {
  await resetDb(db);
  const user = await createUser(db, { phone: "+989120000001", role: "teacher" });
  teacherId = (await createTeacher(db, user.id)).id;
});

async function learner(phone: string, name: string) {
  const user = await createUser(db, { phone });
  const [s] = await db
    .insert(students)
    .values({ userId: user.id, fullNameFa: name, phone })
    .returning({ id: students.id });
  await db.insert(teacherLearners).values({ teacherId, studentId: s.id, status: "active" });
  return s.id;
}

async function makeClass(
  type: "private" | "group",
  studentIds: string[],
  price = "650000",
  time = "08:00",
  billing: "session" | "course" = type === "private" ? "session" : "course",
) {
  const made = await createClass(
    newClassSchema.parse({
      nameFa: type === "private" ? "خصوصی" : "گروه",
      nameEn: "",
      level: "A2",
      type,
      billing,
      sessionCount: type === "private" ? "10" : "12",
      sessionMinutes: "60",
      // Saturday + Sunday: 24 Oct..21 Nov are Aban 1405 (the 9th session is Aban 30), the 10th is 1 Azar.
      slots: JSON.stringify([
        { weekday: 0, time },
        { weekday: 1, time },
      ]),
      startsOn: "2026-10-24",
      price,
      description: "",
      isPublic: false,
      studentIds: JSON.stringify(studentIds),
    }),
    teacherId,
    created,
  );
  if (!made.ok) throw new Error(made.error);
  const list = await db
    .select()
    .from(sessions)
    .where(eq(sessions.classId, made.id))
    .orderBy(asc(sessions.startsAt));
  return { classId: made.id, list };
}

const hold = (sessionId: string, studentId: string, status: "present" | "absent" | "excused") =>
  markHeld(teacherId, sessionId, { [studentId]: status }, later);

/** Ten sessions: 1 present, 2 present, 3 absent, 4 excused, 5 present, 6 present, 7 present, 8 cancelled, 9 present, 10 present (1 Azar). */
async function monthOfSessions() {
  const sara = await learner("+989130000001", "سارا");
  const { classId, list } = await makeClass("private", [sara]);
  const marks = [
    "present",
    "present",
    "absent",
    "excused",
    "present",
    "present",
    "present",
    null,
    "present",
    "present",
  ] as const;
  for (const [i, m] of marks.entries()) {
    if (m) await hold(list[i].id, sara, m);
    else expect(await cancelSession(teacherId, list[i].id, null, "teacher", created)).toBe(true);
  }
  return { sara, classId, list };
}

describe("per-session invoices for a private class", () => {
  it("charges held sessions at the price of their day; absences count, excused and cancelled do not", async () => {
    const { sara, classId } = await monthOfSessions();
    // 650,000 until 7 Nov, then 700,000: 8 Nov is the first session at the new price.
    await db
      .insert(classPrices)
      .values({ classId, priceToman: 700_000, effectiveFrom: "2026-11-08" });

    const id = await draftSessions(teacherId, classId, sara, later);
    expect(id).not.toBeNull();
    const [row] = await listInvoiceRows(teacherId, later);
    // 24, 25, 31 Oct (the last an absence) and 7 Nov at 650k; 8, 14, 21 and 22 Nov at 700k.
    expect(row).toMatchObject({
      kind: "sessions",
      period: null,
      status: "draft",
      total: 4 * 650_000 + 4 * 700_000,
      paid: 0,
    });
    const detail = await invoiceDetail(id!, { teacherId }, later);
    expect(detail!.lines).toHaveLength(8);
    expect(detail!.skipped.map((s) => s.why).sort()).toEqual(["cancelled", "excused"]);
  });

  it("a learner's first cancel of the month is free, the next is charged; a teacher's never", async () => {
    const sara = await learner("+989130000001", "سارا");
    const { classId, list } = await makeClass("private", [sara]);
    // All in Aban: 24 Oct by the teacher, 25 Oct and 31 Oct by Sara, 1 Nov held.
    expect(await cancelSession(teacherId, list[0].id, null, "teacher", created)).toBe(true);
    expect(await cancelSession(teacherId, list[1].id, "exam", "learner", created)).toBe(true);
    expect(await cancelSession(teacherId, list[2].id, null, "learner", created)).toBe(true);
    await hold(list[3].id, sara, "present");
    const rows = await chargeableSessions(db, classId, sara);
    expect(rows.map((r) => r.id)).toEqual([list[2].id, list[3].id]);
    const id = await draftSessions(teacherId, classId, sara, later);
    const detail = await invoiceDetail(id!, { teacherId }, later);
    expect(detail!.skipped.map((s) => s.why)).toEqual(["cancelled", "learnerFree"]);
  });

  it("a group session is always the teacher's cancel", async () => {
    const sara = await learner("+989130000001", "سارا");
    const { list } = await makeClass("group", [sara]);
    expect(await cancelSession(teacherId, list[0].id, null, "learner", created)).toBe(true);
    const [row] = await db.select().from(sessions).where(eq(sessions.id, list[0].id));
    expect(row.cancelledBy).toBe("teacher");
  });

  it("a price edited on the class applies to every session not invoiced yet", async () => {
    const { sara, classId } = await monthOfSessions();
    await db
      .insert(classPrices)
      .values({ classId, priceToman: 700_000, effectiveFrom: "2026-11-08" });
    const edit = {
      nameFa: "خصوصی",
      nameEn: null,
      level: "A2" as const,
      type: "private" as const,
      billing: "session" as const,
      price: 800_000,
      description: null,
      isPublic: false,
    };
    expect(await updateClass(teacherId, classId, edit)).toEqual({ ok: true });
    expect(await db.select().from(classPrices)).toHaveLength(0);
    await draftSessions(teacherId, classId, sara, later);
    expect((await listInvoiceRows(teacherId, later))[0].total).toBe(8 * 800_000);
  });

  it("a free class draws no invoice", async () => {
    const sara = await learner("+989130000001", "سارا");
    const { classId, list } = await makeClass("private", [sara], "0");
    await hold(list[0].id, sara, "present");
    expect(await draftSessions(teacherId, classId, sara, later)).toBeNull();
    expect(await db.select().from(invoices)).toHaveLength(0);
  });

  it("is idempotent: a session is billed once", async () => {
    const { sara, classId } = await monthOfSessions();
    expect(await draftSessions(teacherId, classId, sara, later)).not.toBeNull();
    expect(await draftSessions(teacherId, classId, sara, later)).toBeNull();
    expect(await db.select().from(billedSessions)).toHaveLength(8);
    expect(await chargeableSessions(db, classId, sara)).toHaveLength(0);
  });

  it("does not charge sessions before the learner joined", async () => {
    const sara = await learner("+989130000001", "سارا");
    const { classId, list } = await makeClass("private", []);
    for (const i of [0, 1])
      expect(await markHeld(teacherId, list[i].id, {}, later)).toEqual({ ok: true });
    await db.insert(enrollments).values({ classId, studentId: sara, startedAt: list[2].startsAt });
    for (const i of [2, 3]) await hold(list[i].id, sara, "present");
    const rows = await chargeableSessions(db, classId, sara);
    expect(rows.map((r) => r.id)).toEqual([list[2].id, list[3].id]);
  });

  it("'Don't charge' removes a session; charging it again puts it back", async () => {
    const { sara, classId, list } = await monthOfSessions();
    const id = (await draftSessions(teacherId, classId, sara, later))!;
    expect(await setExempt(teacherId, id, list[1].id, true)).toEqual({ ok: true });
    expect((await listInvoiceRows(teacherId, later))[0].total).toBe(7 * 650_000);
    expect(await setExempt(teacherId, id, list[1].id, false)).toEqual({ ok: true });
    expect((await listInvoiceRows(teacherId, later))[0].total).toBe(8 * 650_000);
  });

  it("a deleted invoice is gone, and its sessions go on a new draft", async () => {
    const { sara, classId } = await monthOfSessions();
    const first = (await draftSessions(teacherId, classId, sara, later))!;
    expect(await deleteInvoice(teacherId, first)).toEqual({ ok: true });
    expect(await db.select().from(invoices)).toHaveLength(0);
    expect(await deleteInvoice(teacherId, first)).toEqual({ ok: false, error: "not_found" });
    const next = (await draftSessions(teacherId, classId, sara, later))!;
    const detail = await invoiceDetail(next, { teacherId }, later);
    expect(detail!.lines).toHaveLength(8);
  });

  it("adjustments change the total, discounts included", async () => {
    const { sara, classId } = await monthOfSessions();
    const id = (await draftSessions(teacherId, classId, sara, later))!;
    await addAdjustment(teacherId, { invoiceId: id, description: "book", amount: 200_000 });
    await addAdjustment(teacherId, { invoiceId: id, description: "discount", amount: -50_000 });
    expect((await listInvoiceRows(teacherId, later))[0].total).toBe(8 * 650_000 + 150_000);
  });

  it("other teachers can't see or change it", async () => {
    const { sara, classId } = await monthOfSessions();
    const id = (await draftSessions(teacherId, classId, sara, later))!;
    const other = await createUser(db, { phone: "+989120000009", role: "teacher" });
    const otherId = (await createTeacher(db, other.id)).id;
    expect(await invoiceDetail(id, { teacherId: otherId }, later)).toBeNull();
    expect(await issueInvoices(otherId, [id])).toEqual([]);
    expect(await deleteInvoice(otherId, id)).toEqual({ ok: false, error: "not_found" });
  });
});

describe("payments and credit", () => {
  async function issued() {
    const { sara, classId } = await monthOfSessions();
    const id = (await draftSessions(teacherId, classId, sara, later))!;
    await issueInvoices(teacherId, [id], later);
    return { sara, id, total: 8 * 650_000 };
  }
  const pay = (studentId: string, invoiceId: string | undefined, amount: number) =>
    recordPayment(teacherId, {
      studentId,
      invoiceId,
      amount,
      paidOn: "2026-12-02",
      method: "cash",
    });

  it("a partial payment leaves the rest; paying more than owed becomes credit", async () => {
    const { sara, id, total } = await issued();
    await pay(sara, id, 1_000_000);
    expect((await listInvoiceRows(teacherId, later))[0]).toMatchObject({
      state: "partial",
      left: total - 1_000_000,
    });
    await pay(sara, id, total - 1_000_000 + 300_000);
    expect((await listInvoiceRows(teacherId, later))[0]).toMatchObject({ state: "paid", left: 0 });
    expect(await creditBalance(db, sara)).toBe(300_000);
  });

  it("credit comes off the next invoice, and voiding gives it back", async () => {
    const { sara, id } = await issued();
    await pay(sara, undefined, 300_000);
    expect(await creditBalance(db, sara)).toBe(300_000);
    const [{ classId }] = await db.select({ classId: invoices.classId }).from(invoices);
    await deleteInvoice(teacherId, id);
    const next = (await draftSessions(teacherId, classId, sara, later))!;
    expect((await invoiceDetail(next, { teacherId }, later))!.row.total).toBe(
      8 * 650_000 - 300_000,
    );
    expect(await creditBalance(db, sara)).toBe(0);
    await deleteInvoice(teacherId, next);
    expect(await creditBalance(db, sara)).toBe(300_000);
  });

  it("an invoice with payments can't be voided", async () => {
    const { sara, id } = await issued();
    await pay(sara, id, 100_000);
    expect(await deleteInvoice(teacherId, id)).toEqual({ ok: false, error: "has_payments" });
  });

  it("a draft can't be paid", async () => {
    const { sara, classId } = await monthOfSessions();
    const id = (await draftSessions(teacherId, classId, sara, later))!;
    expect(await pay(sara, id, 1000)).toEqual({ ok: false, error: "draft" });
  });

  it("isolates payments to the learner's own invoice", async () => {
    const { id } = await issued();
    const other = await learner("+989130000003", "کیان");
    expect(await pay(other, id, 1000)).toEqual({ ok: false, error: "not_found" });
  });
});

describe("receipts", () => {
  async function pending() {
    const { sara, classId } = await monthOfSessions();
    const id = (await draftSessions(teacherId, classId, sara, later))!;
    await issueInvoices(teacherId, [id], later);
    const [student] = await db.select().from(students).where(eq(students.id, sara));
    const [file] = await db
      .insert(files)
      .values({
        ownerUserId: student.userId!,
        originalName: "r.jpg",
        mime: "image/jpeg",
        sizeBytes: 10,
      })
      .returning({ id: files.id });
    const sent = await submitReceipt(sara, file.id, {
      invoiceId: id,
      amount: 2_000_000,
      cardLast4: "5821",
    });
    if (!sent.ok) throw new Error(sent.error);
    return { sara, id, receiptId: sent.id };
  }

  it("an invoice with a pending receipt can't be deleted; a rejected one goes with it", async () => {
    const { id, receiptId } = await pending();
    expect(await deleteInvoice(teacherId, id)).toEqual({ ok: false, error: "has_receipt" });
    expect(await rejectReceipt(teacherId, receiptId, "unreadable")).toMatchObject({ ok: true });
    expect(await deleteInvoice(teacherId, id)).toEqual({ ok: true });
    expect(await db.select().from(receipts)).toHaveLength(0);
  });

  it("approving records a payment at the amount the teacher saw, once", async () => {
    const { id, receiptId } = await pending();
    const ok = await approveReceipt(teacherId, receiptId, 1_900_000, "2026-12-02");
    expect(ok).toMatchObject({ ok: true, amount: 1_900_000 });
    expect(await approveReceipt(teacherId, receiptId, 1_900_000, "2026-12-02")).toEqual({
      ok: false,
      error: "decided",
    });
    const rows = await db.select().from(payments).where(eq(payments.invoiceId, id));
    expect(rows.map((p) => p.amountToman)).toEqual([1_900_000]);
  });

  it("only one receipt waits per invoice, and a rejected one lets the learner try again", async () => {
    const { sara, id, receiptId } = await pending();
    const [file] = await db.select().from(files);
    expect(await submitReceipt(sara, file.id, { invoiceId: id, amount: 1, cardLast4: "" })).toEqual(
      {
        ok: false,
        error: "already_pending",
      },
    );
    expect(await rejectReceipt(teacherId, receiptId, "unreadable")).toMatchObject({ ok: true });
    expect(
      await submitReceipt(sara, file.id, { invoiceId: id, amount: 1, cardLast4: "" }),
    ).toMatchObject({ ok: true });
    expect(await db.select().from(payments)).toHaveLength(0);
  });
});

describe("group courses and moves", () => {
  it("joining a group issues the whole-course fee once", async () => {
    const a = await learner("+989130000001", "علی");
    const { classId } = await makeClass("group", [a], "6500000");
    const rows = await listInvoiceRows(teacherId, later);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "course", status: "issued", total: 6_500_000, classId });
    expect(rows[0].dueOn).toBe("2026-10-21");
  });

  it("a per-session group bills each learner for their own sessions, nothing on joining", async () => {
    const [a, b] = [await learner("+989130000001", "علی"), await learner("+989130000002", "سارا")];
    const { classId, list } = await makeClass("group", [a, b], "300000", "08:00", "session");
    expect(await listInvoiceRows(teacherId, later)).toEqual([]);
    await markHeld(teacherId, list[0].id, { [a]: "present", [b]: "present" }, later);
    await markHeld(teacherId, list[1].id, { [a]: "present", [b]: "absent" }, later);
    await markHeld(teacherId, list[2].id, { [a]: "excused", [b]: "present" }, later);
    // The teacher bills both now; the class still has sessions to come.
    for (const id of [a, b])
      expect(await draftSessions(teacherId, classId, id, later)).not.toBeNull();
    const rows = await listInvoiceRows(teacherId, later);
    const total = (id: string) => rows.find((r) => r.studentId === id)?.total;
    expect(rows.map((r) => [r.kind, r.period, r.classId])).toEqual([
      ["sessions", null, classId],
      ["sessions", null, classId],
    ]);
    // Absences are charged, "Teacher cancel" (excused) is not.
    expect(total(a)).toBe(2 * 300_000);
    expect(total(b)).toBe(3 * 300_000);
  });

  it("moving credits the unused share and takes it off the new class's fee", async () => {
    const ali = await learner("+989130000001", "علی");
    const from = await makeClass("group", [ali], "6500000");
    const to = await makeClass("group", [], "6500000", "14:00");
    await recordPayment(teacherId, {
      studentId: ali,
      invoiceId: (await db.select().from(invoices).where(eq(invoices.classId, from.classId)))[0].id,
      amount: 6_500_000,
      paidOn: "2026-10-20",
      method: "card",
    });
    await hold(from.list[0].id, ali, "present");
    await hold(from.list[1].id, ali, "present");
    const proposal = (await moveCreditProposal(teacherId, from.classId, ali))!;
    // 10 of 12 sessions to come: 6,500,000 × 10 / 12 = 5,416,666 → 5,416,000.
    expect(proposal).toMatchObject({ paid: 6_500_000, remaining: 10, suggested: 5_416_000 });
    expect(
      await moveLearner(teacherId, from.classId, to.classId, ali, created, proposal.suggested),
    ).toEqual({ ok: true });
    const [mine] = await db.select().from(invoices).where(eq(invoices.classId, to.classId));
    expect((await invoiceDetail(mine.id, { teacherId }, later))!.row).toMatchObject({
      total: 6_500_000 - 5_416_000,
      left: 6_500_000 - 5_416_000,
    });
    expect(await creditBalance(db, ali)).toBe(0);
    expect(await db.select().from(studentCredits)).toHaveLength(2);
  });
});

describe("changing how a class is paid", () => {
  const edit = (billing: "session" | "course", price: number) => ({
    nameFa: "گروه",
    nameEn: null,
    level: "A2" as const,
    type: "group" as const,
    billing,
    price,
    description: null,
    isPublic: false,
  });

  it("to per session: the course fee is voided and what was paid becomes credit", async () => {
    const [a, b] = [await learner("+989130000001", "علی"), await learner("+989130000002", "سارا")];
    const { classId, list } = await makeClass("group", [a, b], "6500000");
    const fee = (id: string) => db.select().from(invoices).where(eq(invoices.studentId, id));
    await recordPayment(teacherId, {
      studentId: a,
      invoiceId: (await fee(a))[0].id,
      amount: 1_000_000,
      paidOn: "2026-10-20",
      method: "card",
    });
    expect(await updateClass(teacherId, classId, edit("session", 300_000), later)).toEqual({
      ok: true,
    });
    expect(await listInvoiceRows(teacherId, later)).toEqual([]);
    expect(await creditBalance(db, a)).toBe(1_000_000);
    expect(await creditBalance(db, b)).toBe(0);
    // Ali's credit comes off his sessions invoice; nothing is charged twice.
    expect(
      await markHeld(teacherId, list[0].id, { [a]: "present", [b]: "present" }, later),
    ).toEqual({ ok: true });
    const id = (await draftSessions(teacherId, classId, a, later))!;
    expect((await invoiceDetail(id, { teacherId }, later))!.row.total).toBe(300_000 - 300_000);
    expect(await creditBalance(db, a)).toBe(700_000);
  });

  it("to whole course: each active learner gets the course fee", async () => {
    const [a, b] = [await learner("+989130000001", "علی"), await learner("+989130000002", "سارا")];
    const { classId } = await makeClass("group", [a, b], "300000", "08:00", "session");
    expect(await updateClass(teacherId, classId, edit("course", 5_000_000), later)).toEqual({
      ok: true,
    });
    const rows = await listInvoiceRows(teacherId, later);
    expect(rows.map((r) => [r.kind, r.status, r.total])).toEqual([
      ["course", "issued", 5_000_000],
      ["course", "issued", 5_000_000],
    ]);
  });
});

describe("the sweep", () => {
  it("waits for the class's last session, then drafts once, even if run twice", async () => {
    const sara = await learner("+989130000001", "سارا");
    const { list } = await makeClass("private", [sara]);
    for (const s of list.slice(0, 9)) await hold(s.id, sara, "present");
    await runBillingSweep(teacherId, later);
    expect(await listInvoiceRows(teacherId, later)).toEqual([]);
    await hold(list[9].id, sara, "present");
    await runBillingSweep(teacherId, later);
    await runBillingSweep(teacherId, later);
    const rows = await listInvoiceRows(teacherId, later);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "sessions", status: "draft", total: 10 * 650_000 });
    expect(await db.select().from(attendance)).toHaveLength(10);
  });

  it("sweeps a class once: an invoice the teacher deleted isn't drafted again", async () => {
    const { sara, classId } = await monthOfSessions();
    const id = (await draftSessions(teacherId, classId, sara, later))!;
    await runBillingSweep(teacherId, later);
    expect(await listInvoiceRows(teacherId, later)).toHaveLength(1);
    expect(await deleteInvoice(teacherId, id)).toEqual({ ok: true });
    await runBillingSweep(teacherId, later);
    expect(await listInvoiceRows(teacherId, later)).toEqual([]);
  });

  it("sends each reminder once", async () => {
    const { sara, classId } = await monthOfSessions();
    const id = (await draftSessions(teacherId, classId, sara, later))!;
    await issueInvoices(teacherId, [id], later); // due 8 Dec
    const overdue = fromTehranTime("2026-12-20", "10:00");
    await runBillingSweep(teacherId, overdue);
    await runBillingSweep(teacherId, overdue);
    const sms = await db.select().from(smsMessages);
    expect(sms.map((m) => m.kind)).toEqual(["overdue"]);
    expect(sms[0].status).toBe("logged");
  });

  it("the daily job runs it for every teacher, once", async () => {
    await monthOfSessions();
    const other = await createUser(db, { phone: "+989120000002", role: "teacher" });
    await createTeacher(db, other.id);
    expect(await runBillingSweepForAll(later)).toEqual({ teachers: 2, failed: 0 });
    await runBillingSweepForAll(later);
    const rows = await db.select().from(invoices);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ teacherId, status: "draft", kind: "sessions" });
  });
});
