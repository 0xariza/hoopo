import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { enrollments, files, sessions } from "@/db/schema";
import { fromTehranTime } from "@/lib/format";
import { emptyBoard, type BoardDoc } from "@/lib/board/scene";
import { createClass, createLearner, createTeacher, createUser, resetDb } from "@/test/factories";
import { learnerBoard, linkBoardFiles, readableBoardFile, saveBoard, teacherBoard } from "../board";

beforeEach(() => resetDb(db));

const at = (time: string) => fromTehranTime("2026-10-24", time);
const scene: BoardDoc = {
  v: 2,
  pages: [
    {
      id: "p1",
      name: "Warm-up",
      frames: [{ name: "Warm-up", x: 0, y: 0, w: 1000, h: 640 }],
      items: [{ id: "a", kind: "note", sticky: true, x: 0, y: 0, text: "Hi", fill: "#fdf3d8" }],
    },
    { id: "p2", frames: [], items: [] },
  ],
};

/** Mona's Saturday 08:00–09:30 class with Sara in it; Reza teaches elsewhere; Ali has no place. */
async function setup() {
  const mona = await createUser(db, { phone: "+989120000001", role: "teacher" });
  const reza = await createUser(db, { phone: "+989120000009", role: "teacher" });
  const teacher = await createTeacher(db, mona.id);
  const other = await createTeacher(db, reza.id);
  const saraUser = await createUser(db, { phone: "+989120000002" });
  const sara = await createLearner(db, { userId: saraUser.id });
  const aliUser = await createUser(db, { phone: "+989120000003" });
  await createLearner(db, { userId: aliUser.id });
  const cls = await createClass(db, {
    teacherId: teacher.id,
    slots: [{ weekday: 0, time: "08:00" }],
    startsOn: "2026-10-24",
    sessionCount: 2,
    studentIds: [sara.id],
  });
  return { mona, teacher, other, saraUser, sara, aliUser, cls, session: cls.sessions[0] };
}

describe("teacher boards", () => {
  it("opens an own session without a board, then saves and reopens it", async () => {
    const { teacher, session } = await setup();
    expect((await teacherBoard(teacher.id, session.id))?.doc).toBeNull();
    expect(await saveBoard(teacher.id, session.id, scene)).toBe(true);
    expect((await teacherBoard(teacher.id, session.id))?.doc).toEqual(scene);
    // A second save replaces the first.
    expect(await saveBoard(teacher.id, session.id, emptyBoard("p1"))).toBe(true);
    expect((await teacherBoard(teacher.id, session.id))?.doc).toEqual(emptyBoard("p1"));
  });

  it("never reaches another teacher's session", async () => {
    const { other, session } = await setup();
    expect(await teacherBoard(other.id, session.id)).toBeNull();
    expect(await saveBoard(other.id, session.id, scene)).toBe(false);
  });
});

describe("learner review", () => {
  it("shows the board read only to a learner with a place, once the class is over", async () => {
    const { teacher, saraUser, aliUser, session } = await setup();
    await saveBoard(teacher.id, session.id, scene);
    expect(await learnerBoard(saraUser.id, session.id, at("09:00"))).toBeNull();
    expect((await learnerBoard(saraUser.id, session.id, at("09:31")))?.doc).toEqual(scene);
    expect(await learnerBoard(aliUser.id, session.id, at("09:31"))).toBeNull();
  });

  it("hides cancelled sessions, sessions without a board, and learners who left", async () => {
    const { teacher, saraUser, sara, session } = await setup();
    expect(await learnerBoard(saraUser.id, session.id, at("09:31"))).toBeNull();
    await saveBoard(teacher.id, session.id, scene);
    await db.update(sessions).set({ status: "cancelled" }).where(eq(sessions.id, session.id));
    expect(await learnerBoard(saraUser.id, session.id, at("09:31"))).toBeNull();
    await db.update(sessions).set({ status: "held" }).where(eq(sessions.id, session.id));
    await db.update(enrollments).set({ status: "ended" }).where(eq(enrollments.studentId, sara.id));
    expect(await learnerBoard(saraUser.id, session.id, at("09:31"))).toBeNull();
  });
});

describe("board page images", () => {
  it("are readable by the session's teacher and learners only", async () => {
    const { mona, saraUser, aliUser, session } = await setup();
    const [file] = await db
      .insert(files)
      .values({ ownerUserId: mona.id, originalName: "p42.png", mime: "image/png", sizeBytes: 10 })
      .returning();
    expect(await readableBoardFile(mona.id, file.id)).toBeNull();
    await linkBoardFiles(session.id, [file.id]);
    expect((await readableBoardFile(mona.id, file.id))?.id).toBe(file.id);
    expect((await readableBoardFile(saraUser.id, file.id))?.id).toBe(file.id);
    expect(await readableBoardFile(aliUser.id, file.id)).toBeNull();
  });
});
