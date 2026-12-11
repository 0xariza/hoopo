import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import {
  classes,
  classSlots,
  enrollments,
  invoices,
  payments,
  sessions,
  studentCredits,
  students,
  teacherLearners,
} from "@/db/schema";
import { recordPayment } from "@/server/billing/payments";
import { formatTime, fromTehranTime, tehranDateKey } from "@/lib/format";
import { weekdayOf } from "@/lib/schedule";
import { createTeacher, createUser, resetDb } from "@/test/factories";
import {
  archiveClass,
  createClass,
  deleteClass,
  endEnrollment,
  enroll,
  listClasses,
  listFormingGroups,
  moveLearner,
  newClassSchema,
  nextCourseDefaults,
  rescheduleClass,
  scheduleSchema,
  updateClass,
} from "../classes";
import { classOverview, learnerClasses } from "../stats";

/** Mona's teacher id: every class and learner here is hers unless a test says otherwise. */
let tid: string;
beforeEach(async () => {
  await resetDb(db);
  const mona = await createUser(db, { phone: "+989120000001", role: "teacher" });
  tid = (await createTeacher(db, mona.id)).id;
});

// Thu 22 Mehr 1405 is 2026-10-14; the class starts on Sat 2 Aban (2026-10-24).
const now = fromTehranTime("2026-10-14", "12:00");

const form = (overrides: Record<string, unknown> = {}) =>
  newClassSchema.parse({
    nameFa: "صبح A2",
    nameEn: "Morning A2",
    level: "A2",
    type: "group",
    billing: "course",
    sessionCount: "4",
    sessionMinutes: "90",
    slots: JSON.stringify([
      { weekday: 0, time: "۰۸:۰۰" },
      { weekday: 2, time: "08:00" },
    ]),
    startsOn: "2026-10-24",
    price: "۶٬۵۰۰٬۰۰۰",
    description: "",
    isPublic: true,
    studentIds: "[]",
    ...overrides,
  });

async function teacher() {
  return tid;
}

let n = 0;
async function learner(status: "lead" | "active" | "paused" | "left" = "active") {
  const [row] = await db
    .insert(students)
    .values({
      fullNameFa: `زبان‌آموز ${++n}`,
      phone: `+98912100${String(n).padStart(4, "0")}`,
    })
    .returning({ id: students.id });
  await db.insert(teacherLearners).values({ teacherId: tid, studentId: row.id, status });
  return row.id;
}

async function created(overrides: Record<string, unknown> = {}, teacherId?: string) {
  const r = await createClass(form(overrides), teacherId ?? (await teacher()), now);
  if (!r.ok) throw new Error(`class not created: ${r.error}`);
  return r.id;
}

describe("newClassSchema", () => {
  it("reads Persian digits, separators and times; a private class is paid per session", () => {
    const v = form({ type: "private", billing: "course", isPublic: true });
    expect(v.price).toBe(6_500_000);
    expect(v.billing).toBe("session");
    expect(v.isPublic).toBe(false);
    expect(v.slots).toEqual([
      { weekday: 0, minutes: 480 },
      { weekday: 2, minutes: 480 },
    ]);
  });

  it.each([
    [{ slots: "[]" }, "slots", "slots"],
    // An empty form reports the missing days too, not only the start date.
    [{ slots: "[]", startsOn: "" }, "slots", "slots"],
    [{ slots: JSON.stringify([{ weekday: 0, time: "25:00" }]) }, "slots", "slotTime"],
    [
      {
        slots: JSON.stringify([
          { weekday: 0, time: "08:00" },
          { weekday: 0, time: "10:00" },
        ]),
      },
      "slots",
      "slotDay",
    ],
    [{ startsOn: "2026-10-25" }, "startsOn", "startsOnDay"],
    [{ billing: "monthly" }, "billing", "billing"],
    [
      { type: "private", studentIds: JSON.stringify([crypto.randomUUID(), crypto.randomUUID()]) },
      "studentIds",
      "tooMany",
    ],
    [{ sessionMinutes: "50" }, "sessionMinutes", "sessionMinutes"],
    [{ price: "" }, "price", "price"],
  ])("refuses %o", (overrides, field, key) => {
    const r = newClassSchema.safeParse({
      nameFa: "صبح A2",
      nameEn: "Morning A2",
      level: "A2",
      type: "group",
      billing: "course",
      sessionCount: "4",
      sessionMinutes: "90",
      slots: JSON.stringify([{ weekday: 0, time: "08:00" }]),
      startsOn: "2026-10-24",
      price: "100",
      description: "",
      isPublic: false,
      studentIds: "[]",
      ...overrides,
    });
    expect(r.success).toBe(false);
    expect(r.error!.issues.map((i) => [i.path[0], i.message])).toContainEqual([field, key]);
  });
});

describe("a free class", () => {
  it("takes a typed ۰ as free; a blank price is still an error", () => {
    expect(form({ price: "۰" }).price).toBe(0);
    expect(newClassSchema.safeParse({ ...form(), price: "" }).success).toBe(false);
  });

  it("issues no invoice when a learner joins", async () => {
    const a = await learner();
    const id = await created({ price: "0", studentIds: JSON.stringify([a]) });
    expect(await db.select().from(invoices).where(eq(invoices.classId, id))).toHaveLength(0);
  });
});

describe("createClass", () => {
  it("creates the slots and exactly the planned sessions", async () => {
    const id = await created();
    expect(await db.select().from(classSlots).where(eq(classSlots.classId, id))).toHaveLength(2);
    const rows = await db
      .select()
      .from(sessions)
      .where(eq(sessions.classId, id))
      .orderBy(sessions.startsAt);
    expect(rows.map((s) => s.startsAt)).toEqual([
      fromTehranTime("2026-10-24", "08:00"),
      fromTehranTime("2026-10-26", "08:00"),
      fromTehranTime("2026-10-31", "08:00"),
      fromTehranTime("2026-11-02", "08:00"),
    ]);
    expect(rows[0].endsAt).toEqual(fromTehranTime("2026-10-24", "09:30"));
  });

  it("refuses a start in the past", async () => {
    const r = await createClass(form({ startsOn: "2026-10-10" }), await teacher(), now);
    expect(r).toEqual({ ok: false, error: "past" });
  });

  it("takes a class that starts 15 minutes from now, today", async () => {
    const at = new Date(Date.now() + 15 * 60_000);
    const day = tehranDateKey(at);
    const time = formatTime(at, "en");
    const r = await createClass(
      form({ startsOn: day, slots: JSON.stringify([{ weekday: weekdayOf(day), time }]) }),
      await teacher(),
    );
    expect(r.ok, `${day} ${time}: ${JSON.stringify(r)}`).toBe(true);
  });

  it("refuses times that overlap another class and names it", async () => {
    const t = await teacher();
    await created({}, t);
    const r = await createClass(
      form({
        nameFa: "مکالمه B1",
        nameEn: "Speaking B1",
        slots: JSON.stringify([{ weekday: 2, time: "09:00" }]),
        startsOn: "2026-10-26",
      }),
      t,
      now,
    );
    expect(r).toMatchObject({ ok: false, error: "clash", clash: { nameEn: "Morning A2" } });
  });

  it("the database itself refuses overlapping sessions", async () => {
    const t = await teacher();
    const id = await created({}, t);
    await expect(
      db.insert(sessions).values({
        teacherId: t,
        classId: id,
        startsAt: fromTehranTime("2026-10-24", "09:00"),
        endsAt: fromTehranTime("2026-10-24", "10:00"),
      }),
    ).rejects.toMatchObject({ cause: { code: "23P01" } });
  });

  it("seats the chosen learners and makes leads active", async () => {
    const lead = await learner("lead");
    const id = await created({ studentIds: JSON.stringify([lead]) });
    const [row] = await db
      .select()
      .from(teacherLearners)
      .where(eq(teacherLearners.studentId, lead));
    expect(row.status).toBe("active");
    expect(row.startedAt).not.toBeNull();
    expect((await learnerClasses(tid, lead)).map((c) => c.classId)).toEqual([id]);
  });

  it("creates nothing when a chosen learner has left", async () => {
    const gone = await learner("left");
    const r = await createClass(form({ studentIds: JSON.stringify([gone]) }), await teacher(), now);
    expect(r).toEqual({ ok: false, error: "learner_unavailable" });
    expect(await listClasses(tid)).toEqual([]);
  });
});

describe("seats", () => {
  it("seats one learner in a private class, even when two requests race for it", async () => {
    const id = await created({ type: "private" });
    const [a, b] = [await learner(), await learner()];
    const results = await Promise.all([enroll(tid, id, a), enroll(tid, id, b)]);
    expect(results.map((r) => r.ok).sort()).toEqual([false, true]);
    expect(results).toContainEqual({ ok: false, error: "full" });
    const active = await db
      .select()
      .from(enrollments)
      .where(and(eq(enrollments.classId, id), eq(enrollments.status, "active")));
    expect(active).toHaveLength(1);
  });

  it("a group takes any number of learners", async () => {
    const id = await created();
    for (let i = 0; i < 6; i++)
      expect(await enroll(tid, id, await learner())).toMatchObject({ ok: true });
    expect((await listClasses(tid))[0]).toMatchObject({ taken: 6, state: "open" });
  });

  it("refuses the same learner twice and anyone who left", async () => {
    const id = await created();
    const s = await learner();
    await enroll(tid, id, s);
    expect(await enroll(tid, id, s)).toEqual({ ok: false, error: "already" });
    expect(await enroll(tid, id, await learner("left"))).toEqual({
      ok: false,
      error: "unavailable",
    });
  });

  it("ending a place frees the seat and keeps the history", async () => {
    const id = await created({ type: "private" });
    const [a, c] = [await learner(), await learner()];
    await enroll(tid, id, a);
    expect(await enroll(tid, id, c)).toEqual({ ok: false, error: "full" });
    expect(await endEnrollment(tid, id, a)).toBe(true);
    expect(await enroll(tid, id, c)).toMatchObject({ ok: true });
    expect((await learnerClasses(tid, a))[0].status).toBe("ended");
  });

  it("moves a learner only when the other class has a seat", async () => {
    const t = await teacher();
    const from = await created({}, t);
    const to = await created(
      {
        nameFa: "مکالمه B1",
        nameEn: "Speaking B1",
        type: "private",
        slots: JSON.stringify([{ weekday: 4, time: "18:00" }]),
        startsOn: "2026-10-28",
      },
      t,
    );
    const [a, b] = [await learner(), await learner()];
    await enroll(tid, from, a);
    await enroll(tid, from, b);
    expect(await moveLearner(tid, from, to, a)).toEqual({ ok: true });
    expect(await moveLearner(tid, from, to, b)).toEqual({ ok: false, error: "full" });
    // A refused move leaves the learner where they were.
    expect((await learnerClasses(tid, b)).map((c) => [c.nameEn, c.status])).toEqual([
      ["Morning A2", "active"],
    ]);
  });
});

describe("editing and archiving", () => {
  it("changes type and billing, even after invoices; a private class keeps one learner", async () => {
    const edit = {
      nameFa: "صبح A2",
      nameEn: null,
      level: "A2" as const,
      type: "group" as const,
      price: 100,
      description: null,
      isPublic: true,
    };
    const [a, b] = [await learner(), await learner()];
    const id = await created({ studentIds: JSON.stringify([a, b]) });
    // Both joined a whole-course group, so it has course fees; per session, those go (nothing was paid).
    expect(await updateClass(tid, id, { ...edit, billing: "session" })).toEqual({ ok: true });
    expect(await updateClass(tid, id, { ...edit, type: "private", billing: "course" })).toEqual({
      ok: false,
      error: "tooMany",
    });
    await endEnrollment(tid, id, b);
    expect(await updateClass(tid, id, { ...edit, type: "private", billing: "course" })).toEqual({
      ok: true,
    });
    const [row] = await db.select().from(classes).where(eq(classes.id, id));
    expect(row).toMatchObject({ type: "private", billing: "session", isPublic: false });
    expect(await db.select().from(invoices).where(eq(invoices.classId, id))).toHaveLength(0);
  });

  it("archives only an empty class", async () => {
    const id = await created();
    const s = await learner();
    await enroll(tid, id, s);
    expect(await archiveClass(tid, id)).toBe(false);
    await endEnrollment(tid, id, s);
    expect(await archiveClass(tid, id)).toBe(true);
    expect((await listClasses(tid))[0].state).toBe("archived");
  });
});

describe("listing and stats", () => {
  it("shows seats, state and the learners without a running class", async () => {
    const t = await teacher();
    const id = await created({ type: "private" }, t);
    const [a, b] = [await learner(), await learner()];
    await enroll(tid, id, a);
    const idle = b;
    await learner("lead");

    const cards = await listClasses(tid);
    expect(cards[0]).toMatchObject({ taken: 1, billing: "session", state: "full" });
    expect(cards[0].slots).toEqual([
      { weekday: 0, minutes: 480 },
      { weekday: 2, minutes: 480 },
    ]);
    const stats = await classOverview(tid, cards, now);
    expect(stats).toMatchObject({
      todo: { toMark: 0, toReview: 0 },
      // A per-session class owes nothing until its monthly invoice.
      owed: { total: 0, learners: 0, overdue: 0 },
      attendance: { rate: null, absences: 0 },
    });
    expect(stats.byClass[id]).toMatchObject({
      toMark: 0,
      owed: 0,
      attendance: null,
      toReview: 0,
    });
    expect(stats.byClass[id].sessions.held).toBe(0);
    expect(stats.byClass[id].next).not.toBeNull();
    expect(stats.withoutClass.map((s) => s.id)).toEqual([idle]);
  });
});

describe("listFormingGroups", () => {
  it("shows public groups with sessions ahead, however many learners they have", async () => {
    const t = await teacher();
    const open = await created({}, t);
    const big = await created(
      {
        nameFa: "بزرگ",
        slots: JSON.stringify([{ weekday: 1, time: "10:00" }]),
        startsOn: "2026-10-25",
      },
      t,
    );
    await created(
      {
        nameFa: "پنهان",
        isPublic: false,
        slots: JSON.stringify([{ weekday: 3, time: "10:00" }]),
        startsOn: "2026-10-27",
      },
      t,
    );
    await enroll(tid, open, await learner());
    for (let i = 0; i < 5; i++) await enroll(tid, big, await learner());
    const shown = await listFormingGroups(tid);
    expect(shown.map((g) => g.id).sort()).toEqual([open, big].sort());
    expect(shown.find((g) => g.id === open)).toMatchObject({ startsOn: "2026-10-24", level: "A2" });
  });
});

describe("nextCourseDefaults", () => {
  it("is only offered once every session is over, one level up, after the last session", async () => {
    const id = await created();
    const s = await learner();
    await enroll(tid, id, s);
    expect(await nextCourseDefaults(tid, id, "2026-10-14")).toBeNull();

    await db.update(sessions).set({ status: "held" }).where(eq(sessions.classId, id));
    const next = await nextCourseDefaults(tid, id, "2026-10-14");
    expect(next).toMatchObject({
      level: "B1",
      startsOn: "2026-11-07", // the Saturday after the last session (Mon 2026-11-02)
      studentIds: [s],
      price: 6_500_000,
      sessionCount: 4,
      slots: [
        { weekday: 0, minutes: 480 },
        { weekday: 2, minutes: 480 },
      ],
    });
  });

  it("continuing hands the learners on and ends their old places", async () => {
    const t = await teacher();
    const id = await created({}, t);
    const s = await learner();
    await enroll(tid, id, s);
    await db.update(sessions).set({ status: "held" }).where(eq(sessions.classId, id));
    const next = await nextCourseDefaults(tid, id, "2026-10-14");
    const r = await createClass(
      form({
        nameFa: "صبح B1",
        nameEn: "Morning B1",
        level: "B1",
        startsOn: next!.startsOn,
        studentIds: JSON.stringify(next!.studentIds),
        fromClassId: id,
      }),
      t,
      now,
    );
    expect(r.ok).toBe(true);
    expect((await learnerClasses(tid, s)).map((c) => [c.nameEn, c.status])).toEqual([
      ["Morning B1", "active"],
      ["Morning A2", "ended"],
    ]);
  });
});

describe("another teacher", () => {
  async function ali() {
    const user = await createUser(db, { phone: "+989120000009", role: "teacher" });
    return (await createTeacher(db, user.id)).id;
  }

  it("never sees, edits, archives or fills Mona's classes", async () => {
    const sara = await learner();
    const id = await created();
    const other = await ali();
    expect(await listClasses(other)).toEqual([]);
    expect(await listFormingGroups(other)).toEqual([]);
    expect(await nextCourseDefaults(other, id, "2027-01-01")).toBeNull();
    expect(await updateClass(other, id, form())).toEqual({
      ok: false,
      error: "not_found",
    });
    expect(await archiveClass(other, id)).toBe(false);
    expect(await enroll(other, id, sara)).toEqual({ ok: false, error: "finished" });
    expect(await learnerClasses(other, sara)).toEqual([]);
  });

  it("can't seat Mona's learner in their own class, or end her places", async () => {
    const sara = await learner();
    const mine = await created({ studentIds: JSON.stringify([sara]) });
    const other = await ali();
    const theirs = await created({}, other);
    expect(await enroll(other, theirs, sara)).toEqual({ ok: false, error: "unavailable" });
    expect(await endEnrollment(other, mine, sara)).toBe(false);
  });
});

describe("rescheduleClass", () => {
  const schedule = (o: Record<string, unknown>) =>
    scheduleSchema.parse({ sessionCount: "4", sessionMinutes: "90", ...o });
  const times = async (classId: string) =>
    (
      await db
        .select()
        .from(sessions)
        .where(eq(sessions.classId, classId))
        .orderBy(sessions.startsAt)
    ).map((s) => ({ at: s.startsAt, status: s.status, min: (+s.endsAt - +s.startsAt) / 60_000 }));

  it("before the first session, replaces every session and moves the start date", async () => {
    const id = await created();
    const input = schedule({
      sessionCount: "5",
      sessionMinutes: "60",
      slots: JSON.stringify([
        { weekday: 1, time: "10:00" },
        { weekday: 3, time: "10:00" },
      ]),
      startsOn: "2026-10-25",
    });
    expect(await rescheduleClass(tid, id, input, now)).toEqual({ ok: true });
    const list = await times(id);
    expect(list.map((s) => s.at)).toEqual(
      ["2026-10-25", "2026-10-27", "2026-11-01", "2026-11-03", "2026-11-08"].map((d) =>
        fromTehranTime(d, "10:00"),
      ),
    );
    expect(list.every((s) => s.min === 60)).toBe(true);
    const [cls] = await db.select().from(classes).where(eq(classes.id, id));
    expect([cls.startsOn, cls.sessionCount, cls.sessionMinutes]).toEqual(["2026-10-25", 5, 60]);
    const slots = await db.select().from(classSlots).where(eq(classSlots.classId, id));
    expect(slots.map((s) => s.weekday).sort()).toEqual([1, 3]);
  });

  it("mid-course, keeps held and started sessions and replaces the rest", async () => {
    const id = await created();
    const [first] = await times(id);
    await db
      .update(sessions)
      .set({ status: "held", heldAt: first.at })
      .where(and(eq(sessions.classId, id), eq(sessions.startsAt, first.at)));
    const later = fromTehranTime("2026-10-27", "12:00");
    const thursdays = schedule({
      slots: JSON.stringify([{ weekday: 5, time: "17:00" }]),
      startsOn: "2026-10-29",
    });
    expect(await rescheduleClass(tid, id, thursdays, later)).toEqual({ ok: true });
    expect((await times(id)).map((s) => [s.at, s.status])).toEqual([
      [fromTehranTime("2026-10-24", "08:00"), "held"],
      [fromTehranTime("2026-10-26", "08:00"), "scheduled"],
      [fromTehranTime("2026-10-29", "17:00"), "scheduled"],
      [fromTehranTime("2026-11-05", "17:00"), "scheduled"],
    ]);
    const [cls] = await db.select().from(classes).where(eq(classes.id, id));
    expect(cls.startsOn).toBe("2026-10-24");

    expect(
      await rescheduleClass(tid, id, schedule({ ...thursdaysRaw(), sessionCount: "1" }), later),
    ).toEqual({ ok: false, error: "too_few", min: 2 });
  });

  it("refuses a schedule that clashes with another class or lies in the past", async () => {
    const id = await created();
    await created({
      slots: JSON.stringify([{ weekday: 5, time: "17:30" }]),
      startsOn: "2026-10-29",
    });
    const thursdays = schedule(thursdaysRaw());
    expect(await rescheduleClass(tid, id, thursdays, now)).toMatchObject({ error: "clash" });
    const past = schedule({ ...thursdaysRaw(), startsOn: "2026-10-08" });
    expect(await rescheduleClass(tid, id, past, now)).toEqual({ ok: false, error: "past" });
  });

  it("only touches this teacher's classes", async () => {
    const id = await created();
    const ali = await createUser(db, { phone: "+989120000009", role: "teacher" });
    const other = (await createTeacher(db, ali.id)).id;
    expect(await rescheduleClass(other, id, schedule(thursdaysRaw()), now)).toEqual({
      ok: false,
      error: "not_found",
    });
  });

  function thursdaysRaw() {
    return { slots: JSON.stringify([{ weekday: 5, time: "17:00" }]), startsOn: "2026-10-29" };
  }
});

describe("deleteClass", () => {
  it("deletes a class before anything happened, with its sessions and places", async () => {
    const sara = await learner();
    const id = await created({ type: "private", studentIds: JSON.stringify([sara]) });
    expect(await deleteClass(tid, id, now)).toEqual({ ok: true });
    expect(await db.select().from(classes)).toHaveLength(0);
    expect(await db.select().from(sessions)).toHaveLength(0);
    expect(await db.select().from(enrollments)).toHaveLength(0);
  });

  it("refuses once a session was held or has started", async () => {
    const id = await created();
    const during = fromTehranTime("2026-10-24", "08:30");
    expect(await deleteClass(tid, id, during)).toEqual({ ok: false, error: "has_history" });
    await db.update(sessions).set({ status: "held" }).where(eq(sessions.classId, id));
    expect(await deleteClass(tid, id, now)).toEqual({ ok: false, error: "has_history" });
  });

  it("can't delete another teacher's class", async () => {
    const id = await created();
    const ali = await createUser(db, { phone: "+989120000009", role: "teacher" });
    const other = (await createTeacher(db, ali.id)).id;
    expect(await deleteClass(other, id, now)).toEqual({ ok: false, error: "not_found" });
    expect(await deleteClass(other, id, now, true)).toEqual({ ok: false, error: "not_found" });
  });

  it("forced, wipes a class with history and its invoices and payments; an overpayment stays", async () => {
    const sara = await learner();
    const id = await created({ studentIds: JSON.stringify([sara]) });
    await db.update(sessions).set({ status: "held" }).where(eq(sessions.classId, id));
    const [inv] = await db.select().from(invoices).where(eq(invoices.classId, id));
    // 6,500,000 pays the invoice; the 500,000 extra is the learner's credit, not this class's.
    const paid = await recordPayment(tid, {
      studentId: sara,
      invoiceId: inv.id,
      amount: 7_000_000,
      paidOn: "2026-10-20",
      method: "card",
    });
    expect(paid.ok).toBe(true);
    expect(await deleteClass(tid, id, now)).toEqual({ ok: false, error: "has_history" });
    expect(await deleteClass(tid, id, now, true)).toEqual({ ok: true });
    for (const t of [classes, sessions, enrollments, invoices])
      expect(await db.select().from(t)).toHaveLength(0);
    expect(await db.select().from(payments)).toMatchObject([
      { amountToman: 500_000, invoiceId: null },
    ]);
    expect(await db.select().from(studentCredits)).toMatchObject([
      { amountToman: 500_000, reason: "overpayment", invoiceId: null },
    ]);
  });
});
