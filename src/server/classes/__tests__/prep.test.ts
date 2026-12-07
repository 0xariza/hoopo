import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { assignmentRecipients, assignments, sessionBoards, submissions } from "@/db/schema";
import { fromTehranTime } from "@/lib/format";
import { createCourseInvoice } from "@/server/billing/invoices";
import { createClass, createLearner, createTeacher, createUser, resetDb } from "@/test/factories";
import { classPrep } from "../prep";

let teacherId: string;
beforeEach(async () => {
  await resetDb(db);
  const mona = await createUser(db, { phone: "+989120000001", role: "teacher" });
  teacherId = (await createTeacher(db, mona.id)).id;
});

const now = fromTehranTime("2026-12-07", "10:00");

/** A Sat/Mon 10:30 group class with Sara and Ali; sessions 1–3 are before `now`. */
async function setup() {
  const sara = await createLearner(db, { teacherId, fullNameFa: "سارا" });
  const ali = await createLearner(db, { teacherId, fullNameFa: "علی" });
  const cls = await createClass(db, {
    teacherId,
    slots: [
      { weekday: 0, time: "10:30" },
      { weekday: 2, time: "10:30" },
    ],
    startsOn: "2026-11-30",
    studentIds: [sara.id, ali.id],
  });
  const next = cls.sessions.find((s) => s.startsAt > now)!;
  return { cls, next, sara, ali };
}

async function homework(sessionId: string, studentIds: string[], handedIn: string[]) {
  const [a] = await db
    .insert(assignments)
    .values({ teacherId, sessionId, title: "Unit 4", publishedAt: now })
    .returning();
  await db
    .insert(assignmentRecipients)
    .values(studentIds.map((studentId) => ({ assignmentId: a.id, studentId })));
  if (handedIn.length)
    await db
      .insert(submissions)
      .values(handedIn.map((studentId) => ({ assignmentId: a.id, studentId, submittedAt: now })));
}

describe("classPrep", () => {
  it("says nothing is ready for a fresh class", async () => {
    const { cls, next } = await setup();
    expect(await classPrep(teacherId, { ...next, classId: cls.id }, now)).toEqual({
      board: false,
      homework: null,
      owing: [],
    });
  });

  it("reports the board, the latest homework's hand-ins and who still owes", async () => {
    const { cls, next, sara, ali } = await setup();
    const [first, second] = cls.sessions;
    await homework(first.id, [sara.id, ali.id], [sara.id, ali.id]);
    await homework(second.id, [sara.id, ali.id], [ali.id]);
    await db.insert(sessionBoards).values({ sessionId: next.id, teacherId, scene: {} });
    // Course fees are issued at once.
    await db.transaction((tx) =>
      createCourseInvoice(tx, teacherId, cls.id, sara.id, 6_500_000, now),
    );

    expect(await classPrep(teacherId, { ...next, classId: cls.id }, now)).toEqual({
      board: true,
      homework: { handedIn: 1, recipients: 2 },
      owing: [{ fullNameFa: "سارا", fullNameEn: null }],
    });
  });

  it("ignores homework given after the session and other teachers' boards", async () => {
    const { cls, next, sara } = await setup();
    const later = cls.sessions.find((s) => s.startsAt > next.startsAt)!;
    await homework(later.id, [sara.id], []);
    const other = await createUser(db, { phone: "+989120000002", role: "teacher" });
    const otherId = (await createTeacher(db, other.id)).id;
    expect(await classPrep(otherId, { ...next, classId: cls.id }, now)).toMatchObject({
      board: false,
      homework: null,
    });
    expect((await classPrep(teacherId, { ...next, classId: cls.id }, now)).homework).toBeNull();
  });
});
