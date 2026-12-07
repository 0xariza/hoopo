import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { students, teacherLearners } from "@/db/schema";
import { createTeacher, createUser, resetDb } from "@/test/factories";
import { teacherIdsOf } from "../worlds";

beforeEach(async () => {
  await resetDb(db);
});

describe("teacherIdsOf", () => {
  it("gives a teacher their own world and a learner each of their teachers'", async () => {
    const monaUser = await createUser(db, { phone: "+989120000001", role: "teacher" });
    const saraUser = await createUser(db, { phone: "+989120000002", role: "teacher" });
    const mona = await createTeacher(db, monaUser.id);
    const sara = await createTeacher(db, saraUser.id);
    await createTeacher(db, (await createUser(db, { phone: "+989120000003", role: "teacher" })).id);

    const learnerUser = await createUser(db, { phone: "+989130000001" });
    const [learner] = await db
      .insert(students)
      .values({ userId: learnerUser.id, fullNameFa: "نیلوفر", phone: learnerUser.phone })
      .returning();
    await db.insert(teacherLearners).values([
      { teacherId: mona.id, studentId: learner.id },
      { teacherId: sara.id, studentId: learner.id },
    ]);

    expect(await teacherIdsOf(monaUser)).toEqual([mona.id]);
    expect((await teacherIdsOf(learnerUser)).sort()).toEqual([mona.id, sara.id].sort());
  });

  it("gives the owner no world", async () => {
    const owner = await createUser(db, { phone: "+989120000000", role: "owner" });
    expect(await teacherIdsOf(owner)).toEqual([]);
  });
});
